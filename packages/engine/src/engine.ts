import { addDays, countWeekends, daysOfMonth, isWeekend, weekStart, weekday, weekendKey } from './dates';
import { monthCredit, type CreditKey, type MonthCredit } from './presence';
import { Roster } from './roster';
import { festivoWeekendPartners, isFestivoFeriale } from './holidays';
import { SLOT_INFO, buildDemand, fasceOf, isPS, ruotaCanCover, yearCanCover } from './rules';
import type { Assignment, EngineInput, EngineResult, ExtraHistory, Family, History, Position, SlotCode, Warning, Year } from './types';
import { ABSENCE_INFO, RUOTA, coverGroupOf, isPerson } from './types';

// Il turno lungo (a mano) conta nel totale: chi lo fa riceve meno altri turni.
const BALANCED: Family[] = ['PS_LUNGO', 'PS_ALTI', 'PS_AUTO', 'PS_VERDI', 'PS_NOTTE', 'OBI', 'PEDU', 'AMB'];

export const keyOf = (a: { date: string; slot: SlotCode; idx: number }) => `${a.date}|${a.slot}#${a.idx}`;

export function makeRoster(input: EngineInput): Roster {
  return new Roster(input.people, input.enrollments, input.academicYear, input.absences, input.params.exams);
}

export function demandForMonth(input: EngineInput, roster = makeRoster(input)): Position[][] {
  return daysOfMonth(input.month).map((date) =>
    buildDemand(date, { vPresent: roster.vPresent(date) }),
  );
}

/** Chi lavora cosa, giorno per giorno (solo persone, non la ruota comune). */
class Board {
  private byDay = new Map<string, Map<string, SlotCode[]>>();

  add(a: Assignment) {
    if (!isPerson(a.who)) return;
    let day = this.byDay.get(a.date);
    if (!day) this.byDay.set(a.date, (day = new Map()));
    day.set(a.who, [...(day.get(a.who) ?? []), a.slot]);
  }

  slots(personId: string, date: string): SlotCode[] {
    return this.byDay.get(date)?.get(personId) ?? [];
  }

  /** Ha fatto il posto collegato (`prevDaySlot`, `prevDays` giorni prima). */
  linked(personId: string, pos: Position): boolean {
    return !!pos.prevDaySlot && this.slots(personId, addDays(pos.date, -(pos.prevDays ?? 1))).includes(pos.prevDaySlot);
  }

  /** Giorni con una notte in PS nella settimana (lun–dom) che contiene `date`. */
  nightsInWeek(personId: string, date: string): string[] {
    const monday = weekStart(date);
    return [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i)).filter((d) => this.slots(personId, d).includes('PS_NOTTE'));
  }

  /** Lavora in PS sia sabato sia domenica prima del lunedì `monday`. */
  psWholeWeekend(personId: string, monday: string): boolean {
    return [addDays(monday, -2), addDays(monday, -1)].every((d) => this.slots(personId, d).some(isPS));
  }

  /** Ped Urg 12h (M+P) sia sabato sia domenica prima del martedì `tuesday`. */
  pedu12hWeekend(personId: string, tuesday: string): boolean {
    return [addDays(tuesday, -3), addDays(tuesday, -2)].every((d) => {
      const s = this.slots(personId, d);
      return s.includes('PEDU_M') && s.includes('PEDU_P');
    });
  }

  /** OBI 12h sia sabato sia domenica prima del lunedì `monday`. */
  obiWholeWeekend(personId: string, monday: string): boolean {
    return [addDays(monday, -2), addDays(monday, -1)].every((d) => this.slots(personId, d).includes('OBI_M'));
  }

  /** 12h (mattina e pomeriggio) nel festivo infrasettimanale `date`. */
  festivo12h(personId: string, date: string): boolean {
    if (!isFestivoFeriale(date)) return false;
    const fasce = this.slots(personId, date).map((s) => SLOT_INFO[s].fascia);
    return fasce.includes('M') && fasce.includes('P');
  }

  /**
   * Smonto (preferenza): il lunedì per chi fa PS o OBI sab+dom, il martedì per Ped Urg 12h sab+dom
   * (il lunedì se è festivo: il blocco finisce la domenica), il giorno dopo per chi fa 12h in un festivo infrasettimanale.
   * Restituisce il motivo, o null.
   */
  restDue(personId: string, date: string): string | null {
    const wd = weekday(date);
    if (this.festivo12h(personId, addDays(date, -1))) return 'Smonto dopo il festivo non rispettato';
    if (wd === 1 && (this.psWholeWeekend(personId, date) || this.obiWholeWeekend(personId, date))) return 'Smonto dopo il weekend non rispettato';
    if (wd === 1 && isFestivoFeriale(date) && this.pedu12hWeekend(personId, addDays(date, 1))) return 'Smonto dopo il weekend non rispettato';
    if (wd === 2 && !isFestivoFeriale(addDays(date, -1)) && this.pedu12hWeekend(personId, date)) return 'Smonto dopo il weekend non rispettato';
    return null;
  }

  /** Lavora di giorno sia nel festivo infrasettimanale sia nel weekend attaccato (dovrebbero essere persone diverse). */
  festivoWeekendClash(personId: string, date: string): boolean {
    return festivoWeekendPartners(date).some((d) => this.slots(personId, d).some((s) => SLOT_INFO[s].fascia !== 'N'));
  }
}

const ZERO = Object.fromEntries(Object.values(SLOT_INFO).map((x) => [x.family, 0])) as Record<Family, number>;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function countAssignments(assignments: Assignment[]): History {
  const h: History = {};
  for (const a of assignments) {
    if (!isPerson(a.who)) continue;
    const fam = SLOT_INFO[a.slot].family;
    const row = (h[a.who] ??= {});
    row[fam] = (row[fam] ?? 0) + 1;
  }
  return h;
}

/** Un blocco Ped Urg inizia con Ped Urg pomeriggio di venerdì, o con Ped Urg del sabato se il venerdì è festivo. */
const isBlockStart = (a: { date: string; slot: SlotCode }) =>
  !isFestivoFeriale(a.date) &&
  ((a.slot === 'PEDU_P' && weekday(a.date) === 5) || (a.slot === 'PEDU_M' && weekday(a.date) === 6 && isFestivoFeriale(addDays(a.date, -1))));
/** Un weekend di OBI inizia con OBI mattina di sabato. */
const isObiWeekendStart = (a: { date: string; slot: SlotCode }) => a.slot === 'OBI_M' && weekday(a.date) === 6;

/**
 * Giorni di sabato/domenica lavorati, giorni festivi infrasettimanali lavorati, blocchi Ped Urg e weekend di OBI
 * iniziati, per persona (la ruota comune non conta).
 */
export function countExtras(assignments: Assignment[]): ExtraHistory {
  const days = new Map<string, Set<string>>();
  const festivi = new Map<string, Set<string>>();
  const out: ExtraHistory = {};
  for (const a of assignments) {
    if (!isPerson(a.who)) continue;
    const row = (out[a.who] ??= { weekend: 0, blocks: 0, obiWeekends: 0 });
    if (isBlockStart(a)) row.blocks++;
    if (isObiWeekendStart(a)) row.obiWeekends!++;
    if (isWeekend(a.date)) days.set(a.who, (days.get(a.who) ?? new Set()).add(a.date));
    if (isFestivoFeriale(a.date)) festivi.set(a.who, (festivi.get(a.who) ?? new Set()).add(a.date));
  }
  for (const [p, d] of days) out[p].weekend = d.size;
  for (const [p, d] of festivi) out[p].festivi = d.size;
  return out;
}

/** Tetto di weekend lavorati nel mese per anno di corso (preferenza forte): anche una sola giornata conta come weekend. */
export const MAX_WEEKENDS: Partial<Record<number, number>> = { 5: 2 };

/** Pesi del punteggio: più alto = meno adatto. Descritti anche nella scheda Regole. */
export const WEIGHTS = {
  /** per ogni turno dello stesso tipo già fatto */
  family: 3,
  /** per ogni turno fatto in totale */
  total: 1,
  /** in più per ogni notte già fatta (solo per i posti di notte): le notti pesano più degli altri turni */
  night: 6,
  /** per ogni giorno di weekend già lavorato (solo per i posti di sabato e domenica) */
  weekend: 4,
  /** per ogni giorno festivo infrasettimanale già lavorato (solo per i posti dei festivi) */
  festivo: 4,
  /** se il posto viola lo smonto dopo il weekend o dopo il festivo */
  weekendRest: 8,
  /** se la persona lavora di giorno sia nel festivo infrasettimanale sia nel weekend attaccato */
  festivoWeekend: 40,
  /** se il posto porta un V anno oltre il tetto di weekend nel mese (anche una sola giornata conta come weekend) */
  weekendCap: 40,
  /** per ogni notte in più nella stessa settimana (lun–dom), anche se collegata (alti del sabato → notte di domenica) */
  weekNights: 60,
  /** posto di weekend a chi ha già lavorato un altro weekend nel mese: prima chi è ancora a zero */
  weekendShare: 20,
  /** a chi è ancora senza weekend, al posto della persona collegata al giorno prima (es. scambio del III anno la domenica) */
  linkBreak: 10,
  /** per ogni giorno del blocco Ped Urg in cui la persona non è disponibile */
  blockMissing: 10,
  /** per ogni blocco Ped Urg o weekend di OBI già fatto (nella scelta di chi fa il blocco) */
  blocks: 50,
} as const;

/** Costo di un calendario completo: tra tutti i tentativi vince quello con il costo più basso. */
export const COST = {
  /** per ogni posto scoperto */
  hole: 1000,
  /** per ogni smonto dopo il weekend o dopo il festivo non rispettato */
  weekendRest: 15,
  /** per ogni turno di giorno nel festivo dato a chi lavora di giorno nel weekend attaccato */
  festivoWeekend: 60,
  /** per ogni weekend oltre il tetto mensile, per persona */
  weekendCap: 60,
  /** per ogni notte oltre la prima nella stessa settimana (lun–dom), per persona */
  weekNights: 80,
  /** per ogni persona disponibile nel weekend che resta senza weekend nel mese */
  noWeekend: 40,
  /** per ogni blocco (Ped Urg, OBI e PS del weekend, scambio del III anno) spezzato */
  brokenLink: 20,
  /** squilibrio dentro ogni anno di corso (varianza): turni totali */
  spreadTotal: 2,
  /** squilibrio: giorni di weekend lavorati */
  spreadWeekend: 2,
  /** squilibrio: giorni festivi infrasettimanali lavorati */
  spreadFestivi: 2,
  /** squilibrio: ogni tipo di turno */
  spreadFamily: 1,
  /** squilibrio in più per le notti */
  spreadNight: 10,
  /** per ogni secondo posto di notte mar/gio (gennaio–aprile 2027) andato alla ruota comune invece che a un IV anno */
  ivSecondNight: 40,
} as const;

function variance(xs: number[]): number {
  if (xs.length < 2) return 0;
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length;
}

/**
 * Un tentativo. `lastPassEarly`: i posti `lastPass` si riempiono a fine giornata (true) o a fine mese (false);
 * i tentativi alternano i due modi e vince il costo più basso.
 */
function runOnce(input: EngineInput, roster: Roster, demand: Position[][], rng: () => number, inMonth: MonthCredit, lastPassEarly = false) {
  const board = new Board();
  const lockedKeys = new Set<string>();
  for (const a of input.previous ?? []) board.add(a);
  for (const a of input.locked) {
    board.add(a);
    lockedKeys.add(keyOf(a));
  }

  const counts: Record<string, Record<Family, number>> = {};
  const countOf = (p: string) =>
    (counts[p] ??= { ...ZERO, ...input.history[p] });
  // Chi non c'è sempre: accredito per i giorni di assenza dall'anagrafica, fino a `date` compreso (mai per ferie o indisponibilità).
  const creditOf = (p: string, key: CreditKey, date: string) =>
    (input.credit?.[p]?.[key] ?? 0) + (inMonth.get(p)?.[key]?.[Number(date.slice(8)) - 1] ?? 0);
  const famOf = (p: string, f: Family, date: string) => countOf(p)[f] + creditOf(p, f, date);
  const totalOf = (p: string, date: string) => BALANCED.reduce((s, f) => s + famOf(p, f, date), 0);
  // Chi nel mese copre tutte le tipologie, per anno di corso: il riferimento per chi ne copre solo alcune.
  const fullCover = new Map<Year, string[]>();
  for (const day of demand) {
    const date = day[0]?.date;
    if (!date) continue;
    for (const { person, year } of roster.activeOn(date)) {
      const list = fullCover.get(year) ?? [];
      if (!roster.restricted(person.id, date) && !list.includes(person.id)) fullCover.set(year, [...list, person.id]);
    }
  }
  // Media dei turni totali per anno di corso, tra chi copre tutte le tipologie (ricalcolata dopo ogni assegnazione).
  let version = 0;
  const meanCache = new Map<Year, [number, number, string]>();
  const meanTotal = (year: Year, date: string): number => {
    const c = meanCache.get(year);
    if (c && c[0] === version && c[2] === date) return c[1];
    const ids = fullCover.get(year) ?? [];
    const m = ids.length ? ids.reduce((s, p) => s + totalOf(p, date), 0) / ids.length : 0;
    meanCache.set(year, [version, m, date]);
    return m;
  };
  const extra = input.extraHistory ?? {};
  const weekendDays = new Map<string, Set<string>>();
  const weekendOf = (p: string, date: string) => creditOf(p, 'weekend', date) + (extra[p]?.weekend ?? 0) + (weekendDays.get(p)?.size ?? 0);
  const festivoDays = new Map<string, Set<string>>();
  const festiviOf = (p: string, date: string) => creditOf(p, 'festivi', date) + (extra[p]?.festivi ?? 0) + (festivoDays.get(p)?.size ?? 0);
  const monthBlocks: Record<string, number> = {};
  const blocksOf = (p: string, date: string) => creditOf(p, 'blocks', date) + (extra[p]?.blocks ?? 0) + (monthBlocks[p] ?? 0);
  const monthObi: Record<string, number> = {};
  const obiWeekendsOf = (p: string, date: string) => creditOf(p, 'obiWeekends', date) + (extra[p]?.obiWeekends ?? 0) + (monthObi[p] ?? 0);
  const bump = (p: string, slot: SlotCode, date: string) => {
    version++;
    countOf(p)[SLOT_INFO[slot].family]++;
    if (isWeekend(date)) weekendDays.set(p, (weekendDays.get(p) ?? new Set()).add(date));
    if (isFestivoFeriale(date)) festivoDays.set(p, (festivoDays.get(p) ?? new Set()).add(date));
    if (isBlockStart({ date, slot })) monthBlocks[p] = (monthBlocks[p] ?? 0) + 1;
    if (isObiWeekendStart({ date, slot })) monthObi[p] = (monthObi[p] ?? 0) + 1;
  };
  for (const a of input.locked) if (isPerson(a.who)) bump(a.who, a.slot, a.date);

  const canTake = (p: string, pos: Position): boolean => {
    const year = roster.yearOf(p, pos.date);
    if (!year || !pos.years.includes(year)) return false;
    const slots = [pos.slot, ...pos.alsoSlots];
    if (roster.unavailableForSlots(p, pos.date, slots)) return false;
    if (roster.excludedFrom(p, pos.date, slots)) return false;
    if (board.slots(p, pos.date).length) return false;
    if (board.slots(p, addDays(pos.date, -1)).includes('PS_NOTTE')) return false;
    if (pos.slot === 'PS_NOTTE' && board.slots(p, addDays(pos.date, 1)).length) return false;
    if (pos.notPrevDay && board.slots(p, addDays(pos.date, -1)).includes(pos.slot)) return false;
    return true;
  };

  const blockMissing = (p: string, pos: Position) =>
    (pos.blockAhead ?? []).filter((slots, i) => roster.unavailableForSlots(p, addDays(pos.date, i + 1), slots)).length;

  // Weekend toccati da un posto: il suo giorno e i giorni collegati del blocco (es. notte di venerdì → domenica).
  const weekendsOfPos = (pos: Position): string[] => {
    const days = [pos.date, ...(pos.blockAhead ?? []).flatMap((slots, i) => (slots.length ? [addDays(pos.date, i + 1)] : []))];
    return [...new Set(days.filter(isWeekend).map(weekendKey))];
  };
  const overCap = (p: string, pos: Position): boolean => {
    const cap = MAX_WEEKENDS[roster.yearOf(p, pos.date) ?? 3];
    if (cap === undefined) return false;
    const mine = new Set([...(weekendDays.get(p) ?? [])].map(weekendKey));
    const added = weekendsOfPos(pos).filter((k) => !mine.has(k));
    return added.length > 0 && mine.size + added.length > cap;
  };

  // Notti portate da un posto: la sua, o quella collegata (alti del sabato → notte di domenica).
  const nightsOfPos = (pos: Position): string[] =>
    pos.slot === 'PS_NOTTE'
      ? [pos.date]
      : (pos.blockAhead ?? []).flatMap((slots, i) => (slots.includes('PS_NOTTE') ? [addDays(pos.date, i + 1)] : []));
  const extraNights = (p: string, pos: Position) => nightsOfPos(pos).filter((d) => board.nightsInWeek(p, d).length > 0).length;

  // Ha già lavorato nel mese un weekend diverso da quelli toccati dal posto.
  const otherWeekend = (p: string, pos: Position): boolean => {
    const keys = weekendsOfPos(pos);
    return keys.length > 0 && [...(weekendDays.get(p) ?? [])].some((d) => !keys.includes(weekendKey(d)));
  };

  const score = (p: string, pos: Position): number => {
    // Chi copre solo alcune tipologie (scheda Persone) non si confronta sul totale: vale la media degli altri del suo anno.
    const total = roster.restricted(p, pos.date) ? meanTotal(roster.yearOf(p, pos.date)!, pos.date) : totalOf(p, pos.date);
    let s = famOf(p, SLOT_INFO[pos.slot].family, pos.date) * WEIGHTS.family + total * WEIGHTS.total;
    if (isWeekend(pos.date)) s += weekendOf(p, pos.date) * WEIGHTS.weekend;
    if (pos.slot === 'PS_NOTTE') s += famOf(p, 'PS_NOTTE', pos.date) * WEIGHTS.night;
    if (isFestivoFeriale(pos.date)) s += festiviOf(p, pos.date) * WEIGHTS.festivo;
    if (board.restDue(p, pos.date)) s += WEIGHTS.weekendRest;
    // Festivo attaccato al weekend: persone diverse (solo turni di giorno).
    if (SLOT_INFO[pos.slot].fascia !== 'N' && board.festivoWeekendClash(p, pos.date)) s += WEIGHTS.festivoWeekend;
    // Blocco Ped Urg: meglio chi è disponibile anche nei giorni successivi del blocco.
    s += blockMissing(p, pos) * WEIGHTS.blockMissing;
    if (overCap(p, pos)) s += WEIGHTS.weekendCap;
    // Al massimo una notte a settimana, salvo necessità.
    s += extraNights(p, pos) * WEIGHTS.weekNights;
    // Weekend: prima a chi nel mese non ne ha ancora fatto uno.
    if (otherWeekend(p, pos)) s += WEIGHTS.weekendShare;
    return s + rng() * 1.5;
  };

  const out: Assignment[] = [];
  const holes: Position[] = [];
  const assign = (who: string, pos: Position) => {
    for (const slot of [pos.slot, ...pos.alsoSlots]) {
      const a: Assignment = { date: pos.date, slot, idx: pos.idx, who, source: 'suggested' };
      out.push(a);
      board.add(a);
      bump(who, slot, pos.date);
    }
  };
  const isLocked = (pos: Position) => [pos.slot, ...pos.alsoSlots].some((s) => lockedKeys.has(keyOf({ ...pos, slot: s })));

  // Blocchi del mese decisi per primi, ognuno a chi ne ha fatti meno: Ped Urg (ven P → sab 12h → dom 12h → lun M),
  // così nei giorni feriali il motore sa già chi ha il blocco e gli dà meno Ped Urg; OBI del weekend (sab + dom 12h),
  // a rotazione tra i V anno.
  const planned = new Set<string>();
  const byDate = new Map(demand.map((day) => [day[0].date, day]));
  for (const start of demand.flatMap((day) => day.filter((pos) => pos.planBlock))) {
    if (isLocked(start)) continue;
    const people = roster.activeOn(start.date).map((x) => x.person.id);
    const cands = people.filter((p) => canTake(p, start));
    if (!cands.length) continue;
    const doneOf = start.slot === 'OBI_M' ? obiWeekendsOf : blocksOf;
    const blockScore = (p: string) => doneOf(p, start.date) * WEIGHTS.blocks + score(p, start);
    const who = cands.reduce((a, b) => (blockScore(a) <= blockScore(b) ? a : b));
    const chain = [start];
    start.blockAhead!.forEach(([slot], i) => {
      const next = byDate.get(addDays(start.date, i + 1))?.find((pos) => pos.slot === slot && pos.idx === 0);
      if (next) chain.push(next);
    });
    // Se la persona non è disponibile in un giorno, il blocco si ferma lì e il resto lo decide il giro normale.
    for (const pos of chain) {
      if (isLocked(pos) || !canTake(who, pos)) break;
      assign(who, pos);
      planned.add(keyOf(pos));
    }
  }

  // Posti da riempire per ultimi (secondo IV di notte mar/gio, gennaio–aprile 2027), dopo gli altri posti del giorno o del
  // mese: solo a chi è libero quel giorno e il giorno dopo, non ha altre notti nella settimana e non salta uno smonto;
  // altrimenti ruota comune.
  let ivSecondRuota = 0;
  const isLastPass = (pos: Position) => !!pos.lastPass && !pos.manualOnly && !isLocked(pos);
  const fillLastPass = (pos: Position) => {
    const people = roster.activeOn(pos.date).map((x) => x.person.id);
    const cands = people.filter((p) => canTake(p, pos) && extraNights(p, pos) === 0 && !board.restDue(p, pos.date));
    if (cands.length) {
      assign(cands.reduce((a, b) => (score(a, pos) <= score(b, pos) ? a : b)), pos);
    } else {
      out.push({ date: pos.date, slot: pos.slot, idx: pos.idx, who: RUOTA, source: 'suggested' });
      ivSecondRuota++;
    }
  };

  for (const day of demand) {
    const open = day.filter((pos) => !pos.manualOnly && !pos.lastPass && !isLocked(pos) && !planned.has(keyOf(pos)));
    // Chi il giorno prima faceva il posto collegato (blocco Ped Urg, scambio del weekend).
    const linkedOf = (pos: Position, cands: string[]) => (pos.prevDaySlot ? cands.filter((p) => board.linked(p, pos)) : []);
    // Prima i posti che continuano un blocco del giorno prima, poi quelli con meno candidati
    // (evita di bruciare le persone scarse).
    let pending = open;
    while (pending.length) {
      const people = roster.activeOn(pending[0].date).map((x) => x.person.id);
      let best: { pos: Position; cands: string[]; linked: string[] } | null = null;
      for (const pos of pending) {
        const cands = people.filter((p) => canTake(p, pos));
        const linked = linkedOf(pos, cands);
        const better =
          !best ||
          (linked.length > 0 && !best.linked.length) ||
          (linked.length > 0 === best.linked.length > 0 && cands.length < best.cands.length);
        if (better) best = { pos, cands, linked };
      }
      const { pos, cands, linked } = best!;
      pending = pending.filter((p) => p !== pos);

      if (cands.length) {
        // Di norma chi è collegato al giorno prima; nel weekend anche chi nel mese è ancora senza weekend.
        const zero = linked.length && weekendsOfPos(pos).length ? cands.filter((p) => !linked.includes(p) && !weekendDays.get(p)?.size) : [];
        const pool = linked.length ? [...linked, ...zero] : cands;
        const s = (p: string) => score(p, pos) + (zero.includes(p) ? WEIGHTS.linkBreak : 0);
        const who = pool.reduce((a, b) => (s(a) <= s(b) ? a : b));
        assign(who, pos);
      } else if (pos.ruotaFallback) {
        out.push({ date: pos.date, slot: pos.slot, idx: pos.idx, who: RUOTA, source: 'suggested' });
      } else {
        holes.push(pos);
      }
    }
    if (lastPassEarly) for (const pos of day.filter(isLastPass)) fillLastPass(pos);
  }
  if (!lastPassEarly) for (const pos of demand.flat().filter(isLastPass)) fillLastPass(pos);

  // Costo: buchi, smonti del weekend non rispettati, blocchi spezzati, squilibrio dentro ogni anno di corso.
  let restViolations = 0;
  let festivoClashes = 0;
  for (const a of out) {
    if (!isPerson(a.who)) continue;
    if (board.restDue(a.who, a.date)) restViolations++;
    if (isFestivoFeriale(a.date) && SLOT_INFO[a.slot].fascia !== 'N' && board.festivoWeekendClash(a.who, a.date)) festivoClashes++;
  }
  const byKey = new Map(out.map((a) => [keyOf(a), a.who]));
  let brokenLinks = 0;
  for (const day of demand) {
    for (const pos of day) {
      const who = byKey.get(keyOf(pos));
      if (pos.prevDaySlot && who && who !== RUOTA && !board.linked(who, pos)) brokenLinks++;
    }
  }
  let doubleNights = 0;
  for (const a of out) {
    if (a.slot === 'PS_NOTTE' && isPerson(a.who) && board.nightsInWeek(a.who, a.date)[0] !== a.date) doubleNights++;
  }
  // Chi poteva coprire almeno un posto del weekend (anno, disponibilità, attività) ma è rimasto a zero.
  const weekendEligible = new Set<string>();
  for (const pos of demand.flat()) {
    if (pos.manualOnly || !isWeekend(pos.date)) continue;
    const slots = [pos.slot, ...pos.alsoSlots];
    for (const { person, year } of roster.activeOn(pos.date)) {
      if (pos.years.includes(year) && !roster.unavailableForSlots(person.id, pos.date, slots) && !roster.excludedFrom(person.id, pos.date, slots))
        weekendEligible.add(person.id);
    }
  }
  let noWeekend = 0;
  for (const p of weekendEligible) if (!weekendDays.get(p)?.size) noWeekend++;
  let overWeekends = 0;
  for (const [p, days] of weekendDays) {
    const cap = MAX_WEEKENDS[roster.yearOf(p, [...days][0]) ?? 3];
    if (cap !== undefined) overWeekends += Math.max(0, countWeekends(days) - cap);
  }
  let spread = 0;
  const lastDay = demand[demand.length - 1][0].date;
  for (const year of [3, 4, 5]) {
    // Tutti quelli attivi almeno un giorno nel mese, anche se escono prima della fine: i giorni in cui non ci sono valgono come accredito.
    const lastActive = new Map<string, string>();
    for (const day of demand) for (const x of roster.activeOn(day[0].date)) if (x.year === year) lastActive.set(x.person.id, day[0].date);
    const ids = [...lastActive.keys()];
    // Chi copre solo alcune tipologie si bilancia solo su quelle, non sul totale, sui weekend e sui festivi.
    const full = ids.filter((p) => !roster.restricted(p, lastActive.get(p)!));
    const covering = (f: Family) => ids.filter((p) => roster.coversOn(p, lastActive.get(p)!).includes(coverGroupOf(f)!));
    spread += variance(full.map((p) => totalOf(p, lastDay))) * COST.spreadTotal;
    spread += variance(full.map((p) => weekendOf(p, lastDay))) * COST.spreadWeekend;
    spread += variance(full.map((p) => festiviOf(p, lastDay))) * COST.spreadFestivi;
    for (const f of BALANCED) spread += variance(covering(f).map((p) => famOf(p, f, lastDay))) * COST.spreadFamily;
    spread += variance(covering('PS_NOTTE').map((p) => famOf(p, 'PS_NOTTE', lastDay))) * COST.spreadNight;
  }
  return { assignments: out, holes, cost:
      holes.length * COST.hole +
      restViolations * COST.weekendRest +
      festivoClashes * COST.festivoWeekend +
      overWeekends * COST.weekendCap +
      doubleNights * COST.weekNights +
      noWeekend * COST.noWeekend +
      brokenLinks * COST.brokenLink +
      ivSecondRuota * COST.ivSecondNight +
      spread,
  };
}

/** Tentativi per mese: più tentativi, equilibrio migliore (e calcolo più lungo). */
export const RUNS = 200;

/**
 * Genera i suggerimenti del mese. Prova più volte con pareggi rotti a caso e tiene il risultato migliore:
 * meno buchi, più smonti rispettati, carichi più equilibrati.
 */
export function suggestMonth(input: EngineInput): EngineResult {
  const roster = makeRoster(input);
  const demand = demandForMonth(input, roster);
  const inMonth = monthCredit(roster, input.people, input.enrollments, input.academicYear, input.month, demand);
  const rng = mulberry32(input.seed ?? 12345);
  let best: EngineResult | null = null;
  for (let i = 0; i < (input.runs ?? RUNS); i++) {
    const r = runOnce(input, roster, demand, rng, inMonth, i % 2 === 0);
    if (!best || r.cost < best.cost) best = r;
  }
  return best!;
}

/** Avvisi sul calendario (anche per le modifiche manuali). */
export function validate(input: EngineInput, assignments: Assignment[]): Warning[] {
  const roster = makeRoster(input);
  const demand = demandForMonth(input, roster);
  const board = new Board();
  for (const a of input.previous ?? []) board.add(a);
  for (const a of assignments) board.add(a);
  const byKey = new Map(assignments.map((a) => [keyOf(a), a]));
  // Turni da 12h ammessi per giorno (Ped Urg e PS del III anno nel weekend).
  const twelveHours = new Map(
    demand.map((day) => [
      day[0].date,
      day.filter((p) => p.alsoSlots.length).map((p) => [p.slot, ...p.alsoSlots].map((s) => `${s}#${p.idx}`).sort().join()),
    ]),
  );
  const byPersonDay = new Map<string, Assignment[]>();
  for (const a of assignments) {
    const k = `${a.who}|${a.date}`;
    byPersonDay.set(k, [...(byPersonDay.get(k) ?? []), a]);
  }
  const FASCIA_NAME = { M: 'mattina', P: 'pomeriggio', N: 'notte' } as const;
  const out: Warning[] = [];

  for (const a of assignments) {
    if (!a.who) continue;
    const w = (level: Warning['level'], message: string, group?: string) =>
      // Senza gruppo esplicito: stessa persona e stesso giorno (es. le due celle di un 12h) = una riga nell'elenco.
      out.push({ date: a.date, slot: a.slot, idx: a.idx, personId: a.who, level, message, group: group ?? `p|${a.who}|${a.date}` });
    if (a.who === RUOTA) {
      if (!ruotaCanCover(a.slot, a.date)) w('error', 'La ruota comune copre solo le notti previste (mai nei super festivi)');
      continue;
    }
    // Nome esterno scritto a mano: nessun controllo, non è in anagrafica.
    if (!isPerson(a.who)) continue;
    const year = roster.yearOf(a.who, a.date);
    if (!year) {
      w('error', 'Persona non attiva in questa data');
      continue;
    }
    // Scelto a mano (es. una sostituzione): si segnala ma non è un errore.
    if (!yearCanCover(year, a.slot))
      w(a.source === 'manual' ? 'warn' : 'error', `Il ${['', '', '', 'III', 'IV', 'V'][year]} anno di norma non copre questo turno`);
    if (roster.unavailableForSlots(a.who, a.date, [a.slot])) {
      // Cosa ha scritto la persona in Disponibilità, o l'esame del suo anno: si capisce subito da dove viene.
      const kind = roster.absenceOf(a.who, a.date);
      w(
        'error',
        kind && roster.unavailableForSlots(a.who, a.date, [a.slot]) === ABSENCE_INFO[kind].label
          ? `Non disponibile: in Disponibilità ha segnato "${ABSENCE_INFO[kind].short}" (${ABSENCE_INFO[kind].label})`
          : `Non disponibile: esame del ${['', '', '', 'III', 'IV', 'V'][year]} anno`,
      );
    }
    const excluded = roster.excludedFrom(a.who, a.date, [a.slot]);
    if (excluded) w(a.source === 'manual' ? 'warn' : 'error', `Scheda Persone: ${excluded}`);
    // Più turni nello stesso giorno. Stessa fascia (es. PS M e Ped Urg M): errore, la persona non può essere in due posti.
    // Notte e turno di giorno: avviso. Mattina e pomeriggio in posti diversi: avviso leggero. Il 12h previsto non si segnala.
    const sameDay = byPersonDay.get(`${a.who}|${a.date}`) ?? [];
    const others = sameDay.filter((o) => o !== a);
    const clash = others.filter((o) => fasceOf(o.slot).some((f) => fasceOf(a.slot).includes(f)));
    const mine = sameDay.map((o) => `${o.slot}#${o.idx}`).sort().join();
    const twelveH = twelveHours.get(a.date)?.includes(mine) ?? false;
    if (clash.length) {
      const f = fasceOf(a.slot).find((x) => clash.some((o) => fasceOf(o.slot).includes(x)))!;
      // Tutti i turni della persona in quella fascia: stesso messaggio su ogni cella coinvolta.
      const what = sameDay
        .filter((o) => fasceOf(o.slot).includes(f))
        .map((o) => SLOT_INFO[o.slot].label + (sameDay.some((x) => x !== o && x.slot === o.slot) ? ` (${o.idx + 1}° posto)` : ''))
        .sort();
      w('error', `Due turni nella stessa fascia (${FASCIA_NAME[f]}): ${what.join(' e ')}`, `fascia|${a.who}|${a.date}|${f}`);
    } else if (others.length && !twelveH) {
      if ([a, ...others].some((o) => o.slot === 'PS_NOTTE')) w('warn', 'Notte e turno di giorno nello stesso giorno', `nd|${a.who}|${a.date}`);
      else w('info', 'Mattina e pomeriggio nello stesso giorno', `mp|${a.who}|${a.date}`);
    }
    if (board.slots(a.who, addDays(a.date, -1)).includes('PS_NOTTE')) w('error', 'Smonto notte non rispettato');
    const rest = board.restDue(a.who, a.date);
    if (rest) w('warn', rest);
    if (SLOT_INFO[a.slot].fascia !== 'N' && board.festivoWeekendClash(a.who, a.date))
      w('warn', isFestivoFeriale(a.date) ? 'Lavora anche nel weekend attaccato al festivo' : 'Lavora anche nel festivo attaccato al weekend');
    if (a.slot === 'PS_NOTTE') {
      const nights = board.nightsInWeek(a.who, a.date);
      if (nights[0] !== a.date) w('warn', `Più di una notte nella stessa settimana (${nights.length})`);
    }
  }

  // Posti scritti a mano in giorni in cui non esistono (es. alti opzionale nel weekend).
  const exists = new Set(demand.flatMap((day) => day.flatMap((p) => [p.slot, ...p.alsoSlots].map((s) => keyOf({ ...p, slot: s })))));
  for (const a of assignments) {
    if (a.who && !exists.has(keyOf(a)))
      out.push({ date: a.date, slot: a.slot, idx: a.idx, personId: a.who, level: 'warn', message: 'Posto non previsto in questo giorno', group: `p|${a.who}|${a.date}` });
  }

  // Tetto di weekend nel mese: avviso sul primo giorno del weekend di troppo.
  const monthDays = new Set(demand.map((day) => day[0].date));
  const weekendsBy = new Map<string, Set<string>>();
  for (const a of assignments) {
    if (!isPerson(a.who) || !isWeekend(a.date) || !monthDays.has(a.date)) continue;
    weekendsBy.set(a.who, (weekendsBy.get(a.who) ?? new Set()).add(a.date));
  }
  for (const [p, days] of weekendsBy) {
    const sorted = [...days].sort();
    const cap = MAX_WEEKENDS[roster.yearOf(p, sorted[0]) ?? 3];
    if (cap === undefined || countWeekends(sorted) <= cap) continue;
    const seen = new Set<string>();
    for (const d of sorted) {
      if (seen.has(weekendKey(d))) continue;
      seen.add(weekendKey(d));
      if (seen.size === cap + 1)
        out.push({ date: d, personId: p, level: 'warn', message: `Più di ${cap} weekend nel mese (${countWeekends(sorted)})` });
    }
  }

  for (const day of demand) {
    for (const pos of day) {
      const who = byKey.get(keyOf(pos))?.who;
      if (pos.notPrevDay && who && who !== RUOTA && board.slots(who, addDays(pos.date, -1)).includes(pos.slot)) {
        out.push({ date: pos.date, slot: pos.slot, idx: pos.idx, personId: who, level: 'error', message: 'Stessa persona del giorno prima: la domenica cambia' });
      }
      // Turno da 12h: tutte le fasce alla stessa persona.
      for (const s of pos.alsoSlots) {
        const main = byKey.get(keyOf(pos));
        const twin = byKey.get(keyOf({ ...pos, slot: s }));
        const other = twin?.who;
        if (who && other && other !== who) {
          // Diviso a mano (es. mattina e pomeriggio a due persone in un festivo): avviso, come le altre sostituzioni.
          const level = main?.source === 'manual' || twin?.source === 'manual' ? 'warn' : 'error';
          const group = `12h|${pos.date}|${pos.slot}|${pos.idx}`;
          for (const [slot, p] of [[pos.slot, who], [s, other]] as const) {
            out.push({ date: pos.date, slot, idx: pos.idx, personId: p, level, message: 'Turno da 12h diviso tra due persone', group });
          }
        }
      }
      if (pos.manualOnly || who) continue;
      out.push({ date: pos.date, slot: pos.slot, idx: pos.idx, level: 'warn', message: 'Nessuno assegnato' });
    }
  }
  return out;
}

export { Roster };
