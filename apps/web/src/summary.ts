import { OUTSIDE_BALANCE, Roster, countWeekends, daysOfMonth, isFestivoFeriale, isPerson, isWeekend, type Position, type SlotCode, type Year } from '@medtools/engine';
import { academicYearFor, cellsToAssignments, type AppData } from './store';
import type { HeadNode } from './calendarHeaders';

/**
 * Colonne della panoramica (app ed Excel), per tipo di turno. Mattina e pomeriggio sono equivalenti:
 * si contano insieme (in PS restano separati alti, verdi e notte). Un turno da 12h conta come due turni.
 */
export const SUMMARY_TURNS: { key: string; slots: SlotCode[] }[] = [
  { key: 'PS_LUNGO', slots: ['PS_LUNGO'] },
  { key: 'PS_ALTI', slots: ['PS_ALTI_M', 'PS_ALTI_P'] },
  { key: 'PS_VERDI', slots: ['PS_VERDI_M', 'PS_VERDI_P'] },
  { key: 'PS_AUTO', slots: ['PS_AUTO_M', 'PS_AUTO_P'] },
  { key: 'PS_NOTTE', slots: ['PS_NOTTE'] },
  { key: 'OBI', slots: ['OBI_M', 'OBI_P'] },
  { key: 'PEDU', slots: ['PEDU_M', 'PEDU_P'] },
  { key: 'BAMBI', slots: ['BAMBI'] },
  { key: 'AMB', slots: ['AMB'] },
  { key: 'ORTO', slots: ['ORTO'] },
  { key: 'RADIO', slots: ['RADIO'] },
  { key: 'ANEST', slots: ['ANEST'] },
  { key: 'CHIR', slots: ['CHIR'] },
];

/** Colonne dei reparti facoltativi (V e IV anno, fuori dal bilanciamento). */
export const WARD_KEYS = ['ORTO', 'RADIO', 'ANEST', 'CHIR'];

/** Colonne dopo i turni, nell'ordine dell'intestazione. */
export const SUMMARY_EXTRA = ['total', 'scaled', 'weekend', 'weekends', 'festivi', 'ferie', 'indisp', 'parziali'] as const;
export type SummaryExtra = (typeof SUMMARY_EXTRA)[number];

export const SUMMARY_HEADERS: HeadNode[] = [
  { label: 'PS', children: [{ label: 'Lungo' }, { label: 'Alti' }, { label: 'Verdi' }, { label: 'Auton.' }, { label: 'Notte' }] },
  { label: 'OBI' },
  { label: 'Ped Urg' },
  { label: 'Bambi' },
  { label: 'Amb' },
  { label: 'Reparti', children: [{ label: 'Orto' }, { label: 'Radio' }, { label: 'Anest' }, { label: 'Chir' }] },
  { label: 'Totale', children: [{ label: 'Turni' }, { label: 'Proporz.' }] },
  { label: 'Sab/dom', children: [{ label: 'Giorni' }, { label: 'Weekend' }] },
  { label: 'Festivi (lun–ven)' },
  { label: 'Assenze (giorni)', children: [{ label: 'Ferie' }, { label: 'Indisp.' }, { label: 'Parziali' }] },
];

export interface PersonSummary {
  slots: Partial<Record<SlotCode, number>>;
  /** Turni del periodo, senza Bambi e reparti facoltativi (non entrano nel bilanciamento). */
  total: number;
  /** Totale in proporzione: come se la persona fosse stata presente per tutto il periodo (`total` × `refDays` / `activeDays`). */
  scaled: number;
  /** Giorni del periodo in cui la persona è attiva (scheda Persone). Ferie e indisponibilità non li riducono. */
  activeDays: number;
  /** Giorni del periodo in cui il suo anno di corso è presente (il V anno si ferma alla sua ultima data). */
  refDays: number;
  /** Giorni di sabato o domenica con almeno un turno (un 12h conta una volta). */
  weekend: number;
  /** Weekend distinti con almeno un turno: anche una sola giornata conta come weekend. */
  weekends: number;
  /** Giorni festivi infrasettimanali (lun–ven) con almeno un turno; i festivi di sab/dom sono già in `weekend`. */
  festivi: number;
  ferie: number;
  indisp: number;
  parziali: number;
}

/** Turni che non entrano nel totale né nel bilanciamento. */
const OUTSIDE_TOTAL: SlotCode[] = OUTSIDE_BALANCE;

/** Conteggi per persona su uno o più mesi. La ruota comune e i nomi esterni non sono conteggiati. */
export function summarize(data: AppData, months: string[]): Record<string, PersonSummary> {
  const out: Record<string, PersonSummary> = {};
  const get = (id: string) => (out[id] ??= { slots: {}, total: 0, scaled: 0, activeDays: 0, refDays: 0, weekend: 0, weekends: 0, festivi: 0, ferie: 0, indisp: 0, parziali: 0 });
  const weekendDays = new Map<string, Set<string>>();
  const festivoDays = new Map<string, Set<string>>();
  for (const m of months) {
    for (const a of cellsToAssignments(data.assignments[m])) {
      if (!isPerson(a.who)) continue;
      const s = get(a.who);
      s.slots[a.slot] = (s.slots[a.slot] ?? 0) + 1;
      if (!OUTSIDE_TOTAL.includes(a.slot)) s.total++;
      if (isWeekend(a.date)) weekendDays.set(a.who, (weekendDays.get(a.who) ?? new Set()).add(a.date));
      if (isFestivoFeriale(a.date)) festivoDays.set(a.who, (festivoDays.get(a.who) ?? new Set()).add(a.date));
    }
    for (const p of data.people) {
      for (const d of daysOfMonth(m)) {
        const k = data.absences[`${p.id}|${d}`];
        if (!k) continue;
        const s = get(p.id);
        if (k === 'F') s.ferie++;
        else if (k === 'X') s.indisp++;
        else s.parziali++;
      }
    }
  }
  for (const [id, days] of weekendDays) {
    get(id).weekend = days.size;
    get(id).weekends = countWeekends(days);
  }
  for (const [id, days] of festivoDays) get(id).festivi = days.size;
  addPresence(data, months, get);
  return out;
}

/** Giorni di presenza e totale in proporzione. */
function addPresence(data: AppData, months: string[], get: (id: string) => PersonSummary) {
  if (!months.length) return;
  const ay = academicYearFor(data, months[0]);
  const roster = new Roster(data.people, data.enrollments, ay, [], []);
  const days = months.flatMap(daysOfMonth);
  const vDays = days.filter((d) => d <= ay.vLastDay).length;
  for (const p of data.people) {
    const active = days.filter((d) => roster.yearOf(p.id, d));
    if (!active.length) continue;
    const s = get(p.id);
    s.activeDays = active.length;
    s.refDays = roster.yearOf(p.id, active[0]) === 5 ? vDays : days.length;
    s.scaled = Math.round((s.total * s.refDays * 10) / s.activeDays) / 10;
  }
}

/** Nota sotto il riepilogo (Excel e PDF). */
export const SUMMARY_NOTE =
  'Turni del mese per tipo; mattina e pomeriggio insieme. Un turno da 12h conta come due. Sab/dom: Giorni = giorni di sabato o domenica lavorati (non weekend); Weekend = weekend distinti con almeno un turno. Festivi (lun–ven) = giorni festivi infrasettimanali lavorati; i festivi di sabato o domenica sono già in Sab/dom. Totale proporz. = totale riportato al mese intero per chi è presente solo in alcuni periodi. Il totale esclude Bambi e i reparti facoltativi; la ruota comune non è conteggiata.';

export type SummaryCol = string;
export const SUMMARY_COLS: SummaryCol[] = [...SUMMARY_TURNS.map((t) => t.key), ...SUMMARY_EXTRA];
/** Slot contati in una colonna di turni; undefined per totale, weekend e assenze. */
export const turnSlots = (col: SummaryCol) => SUMMARY_TURNS.find((t) => t.key === col)?.slots;

export function summaryValue(s: PersonSummary | undefined, col: SummaryCol): number {
  if (!s) return 0;
  const slots = turnSlots(col);
  return slots ? slots.reduce((n, x) => n + (s.slots[x] ?? 0), 0) : s[col as SummaryExtra];
}

/** Turni che le regole prevedono per ogni anno di corso nel mese (Bambi escluso: dipende dall'interesse). */
export function slotsByYear(demand: Position[][]): Record<Year, Set<SlotCode>> {
  const out: Record<Year, Set<SlotCode>> = { 3: new Set(), 4: new Set(), 5: new Set() };
  for (const day of demand)
    for (const p of day) {
      if (p.manualOnly) continue;
      for (const y of p.years) for (const s of [p.slot, ...p.alsoSlots]) out[y].add(s);
    }
  return out;
}
