import { daysOfMonth, isWeekend, weekday, addDays } from './dates';
import { countAssignments, countExtras } from './engine';
import { isFestivoFeriale } from './holidays';
import type { Roster } from './roster';
import { SLOT_INFO } from './rules';
import { ALL_COVERS, coverGroupOf, type AcademicYear, type Assignment, type Enrollment, type Family, type Person, type Position, type PresenceCredit, type Year } from './types';

/**
 * Bilanciamento in proporzione ai giorni di presenza (date Dal/Al della scheda Persone).
 * Per ogni giorno in cui una persona non è attiva le si accredita la media per giorno di presenza del suo anno di corso:
 * così chi entra o rientra riparte alla pari, senza recuperare i turni dei giorni in cui non c'era.
 * Ferie, indisponibilità ed esami non contano: sono giorni di presenza.
 */
type Extra = 'weekend' | 'festivi' | 'blocks' | 'obiWeekends';
export type CreditKey = Family | Extra;
/** Persona → conteggio → accredito maturato alla fine di ogni giorno del mese (indice 0 = giorno 1). */
export type MonthCredit = Map<string, Partial<Record<CreditKey, number[]>>>;
type Done = Map<Year, Partial<Record<CreditKey, number>>>;

const FAMILIES = [...new Set(Object.values(SLOT_INFO).map((x) => x.family))];
const EXTRAS: Extra[] = ['weekend', 'festivi', 'blocks', 'obiWeekends'];

/** Giorni in cui quel conteggio può crescere. */
function countsOn(key: CreditKey, date: string): boolean {
  if (key === 'weekend') return isWeekend(date);
  if (key === 'festivi') return isFestivoFeriale(date);
  if (key === 'obiWeekends') return weekday(date) === 6;
  if (key === 'blocks') {
    return (weekday(date) === 5 && !isFestivoFeriale(date)) || (weekday(date) === 6 && isFestivoFeriale(addDays(date, -1)));
  }
  return true;
}

/** Tipologia di turno da cui dipende il conteggio. Il turno lungo è facoltativo: non coprirlo non cambia il bilanciamento. */
function coverOf(key: CreditKey) {
  if (key === 'weekend' || key === 'festivi' || key === 'PS_LUNGO') return undefined;
  return coverGroupOf(key === 'blocks' ? 'PEDU' : key === 'obiWeekends' ? 'OBI' : key);
}

const add = (done: Done, year: Year, key: CreditKey, n: number) => {
  const row = done.get(year) ?? {};
  row[key] = (row[key] ?? 0) + n;
  done.set(year, row);
};

function yearsOf(people: Person[], enrollments: Enrollment[], ay: AcademicYear): Map<string, Year> {
  const known = new Set(people.map((p) => p.id));
  return new Map(enrollments.filter((e) => e.academicYear === ay.id && known.has(e.personId)).map((e) => [e.personId, e.year]));
}

function creditFor(roster: Roster, years: Map<string, Year>, ay: AcademicYear, month: string, done: Done): MonthCredit {
  const days = daysOfMonth(month);
  const out: MonthCredit = new Map();
  for (const [year, row] of done) {
    // Dopo l'uscita del V anno nessuno del V anno è presente: quei giorni non sono assenze di qualcuno.
    const yearHere = (d: string) => year !== 5 || d <= ay.vLastDay;
    const ids = [...years].filter(([, y]) => y === year).map(([id]) => id);
    for (const [key, total] of Object.entries(row) as [CreditKey, number][]) {
      if (!total) continue;
      const group = coverOf(key);
      const relevant = days.map((d) => yearHere(d) && countsOn(key, d));
      const present = (p: string, d: string) =>
        roster.yearOf(p, d) !== null && (!group || !ALL_COVERS.includes(group) || roster.coversOn(p, d).includes(group));
      const missing = ids.map((p) => days.map((d, i) => relevant[i] && !present(p, d)));
      const possible = ids.length * relevant.filter(Boolean).length;
      const presentDays = possible - missing.flat().filter(Boolean).length;
      if (!presentDays) continue;
      const rate = total / presentDays;
      ids.forEach((p, n) => {
        if (!missing[n].some(Boolean)) return;
        let sum = 0;
        const mine = out.get(p) ?? {};
        mine[key] = missing[n].map((m) => (sum += m ? rate : 0));
        out.set(p, mine);
      });
    }
  }
  return out;
}

/** Accrediti dei mesi precedenti, ognuno con la media di quel mese (un mese senza turni non accredita niente). */
export function presenceCredit(
  roster: Roster,
  people: Person[],
  enrollments: Enrollment[],
  ay: AcademicYear,
  byMonth: Record<string, Assignment[]>,
): PresenceCredit {
  const years = yearsOf(people, enrollments, ay);
  const out: PresenceCredit = {};
  for (const [month, assignments] of Object.entries(byMonth)) {
    const done: Done = new Map();
    for (const [p, row] of Object.entries(countAssignments(assignments))) {
      const year = years.get(p);
      if (year) for (const f of FAMILIES) add(done, year, f, row[f] ?? 0);
    }
    for (const [p, row] of Object.entries(countExtras(assignments))) {
      const year = years.get(p);
      if (year) for (const k of EXTRAS) add(done, year, k, row[k] ?? 0);
    }
    for (const [p, row] of creditFor(roster, years, ay, month, done)) {
      const mine = (out[p] ??= {});
      for (const [k, v] of Object.entries(row) as [CreditKey, number[]][]) mine[k] = (mine[k] ?? 0) + v[v.length - 1];
    }
  }
  return out;
}

/** Accrediti del mese da generare: la media si stima dai posti che le regole danno a ogni anno di corso. */
export function monthCredit(
  roster: Roster,
  people: Person[],
  enrollments: Enrollment[],
  ay: AcademicYear,
  month: string,
  demand: Position[][],
): MonthCredit {
  const done: Done = new Map();
  for (const pos of demand.flat()) {
    if (pos.manualOnly) continue;
    for (const year of pos.years) {
      const share = 1 / pos.years.length;
      for (const slot of [pos.slot, ...pos.alsoSlots]) add(done, year, SLOT_INFO[slot].family, share);
      if (isWeekend(pos.date)) add(done, year, 'weekend', share);
      if (isFestivoFeriale(pos.date)) add(done, year, 'festivi', share);
      if (pos.planBlock) add(done, year, pos.slot === 'OBI_M' ? 'obiWeekends' : 'blocks', share);
    }
  }
  return creditFor(roster, yearsOf(people, enrollments, ay), ay, month, done);
}
