import { SLOT_INFO, YEAR_COVER_GROUPS, fasceOf } from './rules';
import {
  ABSENCE_BLOCKS,
  ABSENCE_INFO,
  ALL_COVERS,
  COVER_GROUPS,
  coverGroupOf,
  coversOf,
  type Absence,
  type AbsenceKind,
  AcademicYear,
  type CoverGroup,
  Enrollment,
  ExamDay,
  Fascia,
  Person,
  SlotCode,
  Year,
} from './types';
import { academicYearOf } from './dates';

/** Chi c'è, in che anno di corso, e quando è disponibile. */
export class Roster {
  private absences = new Map<string, AbsenceKind>();
  private byId = new Map<string, Person>();

  constructor(
    readonly people: Person[],
    private enrollments: Enrollment[],
    private academicYear: AcademicYear,
    absences: Absence[],
    private exams: ExamDay[],
  ) {
    for (const a of absences) this.absences.set(`${a.personId}|${a.date}`, a.kind);
    for (const p of people) this.byId.set(p.id, p);
  }

  private enrollmentOf(personId: string, date: string): Enrollment | undefined {
    const ay = academicYearOf(date);
    return this.enrollments.find(
      (x) => x.personId === personId && x.academicYear === ay && x.activeFrom <= date && (!x.activeTo || date <= x.activeTo),
    );
  }

  private coversCache = new Map<string, CoverGroup[]>();

  /** Tipologie di turno che la persona copre in quella data (caselle della scheda Persone); tutte se non è attiva. */
  coversOn(personId: string, date: string): CoverGroup[] {
    const k = `${personId}|${date}`;
    let out = this.coversCache.get(k);
    if (!out) {
      const e = this.enrollmentOf(personId, date);
      this.coversCache.set(k, (out = e ? coversOf(this.byId.get(personId), e) : ALL_COVERS));
    }
    return out;
  }

  /**
   * Non copre almeno una tipologia che le regole danno al suo anno in quella data: si bilancia solo sui turni che copre.
   * Una casella tolta per un turno che l'anno non fa (o fa solo dopo l'uscita del V anno) non conta.
   */
  restricted(personId: string, date: string): boolean {
    const covers = this.coversOn(personId, date);
    if (covers.length === ALL_COVERS.length) return false;
    const year = this.yearOf(personId, date);
    if (!year) return false;
    const rules = YEAR_COVER_GROUPS[year];
    const vGone = !this.vPresent(date);
    return ALL_COVERS.some((g) => !covers.includes(g) && (rules[g] === 'yes' || (rules[g] === 'end' && vGone)));
  }

  /** Scheda Persone: la persona non copre uno di questi turni in quella data. */
  excludedFrom(personId: string, date: string, slots: SlotCode[]): string | null {
    const covers = this.coversOn(personId, date);
    if (covers.length === ALL_COVERS.length) return null;
    for (const s of slots) {
      const g = coverGroupOf(SLOT_INFO[s].family);
      if (g && !covers.includes(g)) return `non copre ${COVER_GROUPS.find((x) => x.id === g)!.label}`;
    }
    return null;
  }

  /** Anno di corso della persona in quella data, o null se non è attiva. */
  private yearCache = new Map<string, Map<string, Year | null>>();

  yearOf(personId: string, date: string): Year | null {
    let byDate = this.yearCache.get(personId);
    if (!byDate) this.yearCache.set(personId, (byDate = new Map()));
    let out = byDate.get(date);
    if (out === undefined) byDate.set(date, (out = this.computeYear(personId, date)));
    return out;
  }

  private computeYear(personId: string, date: string): Year | null {
    const ay = academicYearOf(date);
    const e = this.enrollmentOf(personId, date);
    if (!e) return null;
    if (e.year === 5 && ay === this.academicYear.id && date > this.academicYear.vLastDay) return null;
    return e.year;
  }

  private activeCache = new Map<string, { person: Person; year: Year }[]>();

  activeOn(date: string): { person: Person; year: Year }[] {
    let out = this.activeCache.get(date);
    if (!out) {
      out = [];
      for (const person of this.people) {
        const year = this.yearOf(person.id, date);
        if (year) out.push({ person, year });
      }
      this.activeCache.set(date, out);
    }
    return out;
  }

  vPresent(date: string): boolean {
    return this.activeOn(date).some((x) => x.year === 5);
  }

  absenceOf(personId: string, date: string): AbsenceKind | undefined {
    return this.absences.get(`${personId}|${date}`);
  }

  /** Indisponibile in quella fascia per assenza o esame. */
  unavailable(personId: string, date: string, fascia: Fascia): string | null {
    const kind = this.absenceOf(personId, date);
    if (kind && ABSENCE_BLOCKS[kind].includes(fascia)) return ABSENCE_INFO[kind].label;
    const year = this.yearOf(personId, date);
    for (const ex of this.exams) {
      if (ex.date !== date || !year || !ex.years.includes(year)) continue;
      if (!ex.nightOnly || fascia === 'N') return 'esame';
    }
    return null;
  }

  unavailableForSlots(personId: string, date: string, slots: SlotCode[]): string | null {
    for (const s of slots) {
      for (const f of fasceOf(s)) {
        const why = this.unavailable(personId, date, f);
        if (why) return why;
      }
    }
    return null;
  }
}
