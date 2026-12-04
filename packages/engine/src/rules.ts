import { addDays, isWeekend, weekday, weekendKey } from './dates';
import { isFestivoFeriale } from './holidays';
import type { CoverGroup, Fascia, Family, Position, SlotCode, Year } from './types';
import { coverGroupOf } from './types';

export const SLOT_INFO: Record<SlotCode, { family: Family; fascia: Fascia; label: string; allDay?: boolean; fasce?: Fascia[] }> = {
  // 12–18: occupa sia la mattina sia il pomeriggio (disponibilità e doppi turni).
  PS_LUNGO: { family: 'PS_LUNGO', fascia: 'M', label: 'PS turno lungo', fasce: ['M', 'P'] },
  PS_ALTI_M: { family: 'PS_ALTI', fascia: 'M', label: 'PS alti M' },
  PS_ALTI_P: { family: 'PS_ALTI', fascia: 'P', label: 'PS alti P' },
  PS_AUTO_M: { family: 'PS_AUTO', fascia: 'M', label: 'PS autonomo M' },
  PS_AUTO_P: { family: 'PS_AUTO', fascia: 'P', label: 'PS autonomo P' },
  PS_VERDI_M: { family: 'PS_VERDI', fascia: 'M', label: 'PS verdi M' },
  PS_VERDI_P: { family: 'PS_VERDI', fascia: 'P', label: 'PS verdi P' },
  PS_NOTTE: { family: 'PS_NOTTE', fascia: 'N', label: 'Notte PS' },
  OBI_M: { family: 'OBI', fascia: 'M', label: 'OBI M' },
  OBI_P: { family: 'OBI', fascia: 'P', label: 'OBI P' },
  PEDU_M: { family: 'PEDU', fascia: 'M', label: 'Ped Urg M' },
  PEDU_P: { family: 'PEDU', fascia: 'P', label: 'Ped Urg P' },
  BAMBI: { family: 'BAMBI', fascia: 'M', label: 'Bambi' },
  AMB: { family: 'AMB', fascia: 'M', label: 'Ambulatorio' },
  ORTO: { family: 'ORTO', fascia: 'M', label: 'Ortopedia', allDay: true },
  RADIO: { family: 'RADIO', fascia: 'M', label: 'Radiologia', allDay: true },
  ANEST: { family: 'ANEST', fascia: 'M', label: 'Anestesia', allDay: true },
  CHIR: { family: 'CHIR', fascia: 'M', label: 'Chirurgia', allDay: true },
};

/** Fasce occupate da uno slot: i reparti facoltativi valgono tutto il giorno, il turno lungo (12–18) mattina e pomeriggio. */
export const fasceOf = (slot: SlotCode): Fascia[] => SLOT_INFO[slot].fasce ?? (SLOT_INFO[slot].allDay ? ['M', 'P'] : [SLOT_INFO[slot].fascia]);

/** Reparti facoltativi (lun–ven): V o IV anno, solo a mano, fuori dal bilanciamento. */
export const OPTIONAL_WARDS: SlotCode[] = ['ORTO', 'RADIO', 'ANEST', 'CHIR'];

/** Turni che non entrano nel bilanciamento né nel totale. */
export const OUTSIDE_BALANCE: SlotCode[] = ['BAMBI', ...OPTIONAL_WARDS];

/** Colonne del calendario, nell'ordine del foglio. */
export const COLUMNS: { slot: SlotCode; idx: number }[] = [
  { slot: 'PS_LUNGO', idx: 0 },
  { slot: 'PS_ALTI_M', idx: 0 },
  { slot: 'PS_ALTI_M', idx: 1 },
  { slot: 'PS_AUTO_M', idx: 0 },
  { slot: 'PS_VERDI_M', idx: 0 },
  { slot: 'PS_ALTI_P', idx: 0 },
  { slot: 'PS_ALTI_P', idx: 1 },
  { slot: 'PS_AUTO_P', idx: 0 },
  { slot: 'PS_VERDI_P', idx: 0 },
  { slot: 'PS_NOTTE', idx: 0 },
  { slot: 'PS_NOTTE', idx: 1 },
  { slot: 'OBI_M', idx: 0 },
  { slot: 'OBI_P', idx: 0 },
  { slot: 'PEDU_M', idx: 0 },
  { slot: 'PEDU_M', idx: 1 },
  { slot: 'PEDU_P', idx: 0 },
  { slot: 'BAMBI', idx: 0 },
  { slot: 'AMB', idx: 0 },
  { slot: 'ORTO', idx: 0 },
  { slot: 'RADIO', idx: 0 },
  { slot: 'ANEST', idx: 0 },
  { slot: 'CHIR', idx: 0 },
];

export const isPS = (slot: SlotCode) => slot.startsWith('PS_');

/** Vincoli per gruppo (sezione 5): chi NON può coprire uno slot, a prescindere dal giorno. */
export function yearCanCover(year: Year, slot: SlotCode): boolean {
  if (year === 3) return !['PEDU_P', 'OBI_M', 'OBI_P', 'PS_LUNGO', ...OPTIONAL_WARDS].includes(slot);
  return true;
}

/** Super festivi (mese-giorno): la notte di PS solo IV e V anno, senza ruota comune. */
export const SUPER_FESTIVI = ['12-24', '12-25', '12-26', '12-31', '01-01'];
export const isSuperFestivo = (date: string) => SUPER_FESTIVI.includes(date.slice(5));

/** Chi copre un posto di notte: un anno di corso o la ruota comune ('R'). */
export type NightWho = Year | 'R';

/**
 * Notti del weekend: un ciclo di 4 weekend che continua senza ripartire a ogni mese. [posto 1, posto 2].
 * Il primo weekend del ciclo è quello di `NIGHT_CYCLE_START`.
 */
export const NIGHT_CYCLE: [NightWho, NightWho][] = [
  [5, 4],
  [4, 'R'],
  [5, 4],
  [5, 'R'],
];
export const NIGHT_CYCLE_START = '2026-11-07';

/** Posizione (0–3) del weekend nel ciclo delle notti; la domenica va con il suo sabato. */
export const weekendCycle = (date: string) => {
  const weeks = Math.round((Date.parse(weekendKey(date)) - Date.parse(NIGHT_CYCLE_START)) / (7 * 86_400_000));
  return ((weeks % NIGHT_CYCLE.length) + NIGHT_CYCLE.length) % NIGHT_CYCLE.length;
};

/**
 * Dal 1° gennaio al 30 aprile 2027 (meno V anno): mar/gio notte due IV anno (il secondo solo se libero, altrimenti
 * ruota comune: vedi `isIvSecondNight`), e il venerdì notte al IV anno a settimane alterne (vedi `IV_FRIDAY_CYCLE`).
 * Da maggio si torna alle regole di prima.
 */
export const NIGHTS_2027_FROM = '2027-01-01';
export const NIGHTS_2027_TO = '2027-04-30';

/** Il giorno è nel periodo con le notti del 2027 (gennaio–aprile). */
export const inNights2027 = (date: string) => date >= NIGHTS_2027_FROM && date <= NIGHTS_2027_TO;

/** Posizioni del ciclo dei weekend (0–3) il cui venerdì notte è del IV anno: il 2° (IV + RC) e il 4° (V + RC). */
export const IV_FRIDAY_CYCLE = [1, 3];

/** Venerdì notte al IV anno al posto del V (gennaio–aprile 2027, venerdì prima dei weekend 2 e 4 del ciclo). */
export const isIvFriday = (date: string) =>
  inNights2027(date) && weekday(date) === 5 && IV_FRIDAY_CYCLE.includes(weekendCycle(addDays(date, 1)));

/**
 * Secondo posto di notte di martedì e giovedì (gennaio–aprile 2027): un IV anno se è libero, altrimenti la ruota comune.
 * Il motore lo riempie per ultimo, così non toglie IV anno agli altri posti del mese.
 */
export const isIvSecondNight = (date: string) =>
  inNights2027(date) && !isSuperFestivo(date) && [2, 4].includes(weekday(date));

/**
 * I due posti di notte in PS: lun/mer/ven V + ruota comune, mar/gio V + IV, weekend secondo `NIGHT_CYCLE`, super festivi V + IV.
 * Gennaio–aprile 2027: mar/gio IV + IV (il secondo se libero, altrimenti ruota comune); due venerdì ogni 4 settimane IV + ruota comune.
 */
export function nightPlan(date: string): [NightWho, NightWho] {
  if (isSuperFestivo(date)) return [5, 4];
  if (isWeekend(date)) return NIGHT_CYCLE[weekendCycle(date)];
  const tueThu = weekday(date) % 2 === 0;
  if (inNights2027(date)) {
    if (tueThu) return [4, 4];
    if (isIvFriday(date)) return [4, 'R'];
  }
  return tueThu ? [5, 4] : [5, 'R'];
}

/**
 * La ruota comune copre le notti: dove la regola la prevede, e come ripiego dal lunedì al venerdì.
 * Mai nei super festivi.
 */
export function ruotaCanCover(slot: SlotCode, date: string): boolean {
  if (slot !== 'PS_NOTTE' || isSuperFestivo(date)) return false;
  const wd = weekday(date);
  return (wd >= 1 && wd <= 5) || nightPlan(date).includes('R');
}

/**
 * Giorni del blocco Ped Urg dopo il giorno d'inizio: dal venerdì (offset 0) sab 12h, dom 12h, lun M;
 * dal sabato (offset 1, venerdì festivo) dom 12h, lun M. Il lunedì festivo non fa parte del blocco.
 */
function peduBlockAhead(start: string, offset: 0 | 1): SlotCode[][] {
  const out: SlotCode[][] = offset === 0 ? [['PEDU_M', 'PEDU_P'], ['PEDU_M', 'PEDU_P']] : [['PEDU_M', 'PEDU_P']];
  if (!isFestivoFeriale(addDays(start, 3 - offset))) out.push(['PEDU_M']);
  return out;
}

interface DemandContext {
  /** Il V anno c'è quel giorno (non oltre l'ultimo giorno dell'anno). */
  vPresent: boolean;
}

type Draft = Omit<Position, 'date' | 'alsoSlots' | 'ruotaFallback' | 'manualOnly' | 'label'> & Partial<Position>;

/**
 * PS feriale: per ogni giorno (1 = lunedì) e fascia, chi copre i posti alti, il posto verdi e l'autonomo.
 * Il venerdì mattina due alti al V anno (il III fa l'ambulatorio); il venerdì pomeriggio alti V + IV.
 */
const PS_FERIALE: Record<number, Record<'M' | 'P', { alti: Year[]; verdi: Year; auto: Year }>> = {
  1: { M: { alti: [5, 3], verdi: 4, auto: 5 }, P: { alti: [5, 4], verdi: 3, auto: 5 } },
  2: { M: { alti: [5, 4], verdi: 3, auto: 5 }, P: { alti: [5, 3], verdi: 4, auto: 5 } },
  3: { M: { alti: [5, 3], verdi: 4, auto: 5 }, P: { alti: [5, 4], verdi: 3, auto: 5 } },
  4: { M: { alti: [5, 4], verdi: 3, auto: 5 }, P: { alti: [5, 3], verdi: 4, auto: 5 } },
  5: { M: { alti: [5, 5], verdi: 4, auto: 5 }, P: { alti: [5, 4], verdi: 3, auto: 5 } },
};

/**
 * Posti da coprire in un giorno, con chi li può coprire (sezioni 5–6 di CLAUDE.md).
 *
 * Senza V anno (fine ottobre) i suoi posti passano a IV e III anno; l'OBI solo al IV (il III non fa OBI).
 */
export function buildDemand(date: string, ctx: DemandContext): Position[] {
  const wd = weekday(date);
  const drafts: Draft[] = [];
  const v = ctx.vPresent;
  const V: Year[] = v ? [5] : [4, 3];
  const who = (y: Year): Year[] => (y === 5 ? V : [y]);

  const night = nightPlan(date);
  const nightYears = (w: NightWho): Year[] => (w === 'R' ? [] : who(w));
  const vNight = (d: string) => v && nightPlan(d)[0] === 5;

  // Notti nella stessa posizione dell'elenco di sempre (l'ordine conta per i pareggi del motore).
  const pushNights = () => {
    if (isWeekend(date)) {
      // Notte: secondo il ciclo dei weekend (V + IV, IV + ruota comune, V + ruota comune).
      // La domenica il V anno della notte è chi ha fatto gli alti il sabato.
      drafts.push({ slot: 'PS_NOTTE', idx: 0, years: nightYears(night[0]), ...(vNight(date) && wd === 0 && { prevDaySlot: 'PS_ALTI_M' }) });
    } else {
      // Notte (anche nei festivi infrasettimanali): un V anno (chi fa la notte di venerdì fa la domenica gli alti 12h) e,
      // secondo il giorno, la ruota comune (lun/mer/ven) o un IV anno (mar/gio, super festivi).
      // Il IV anno di notte conta come una notte, anche nel bilanciamento.
      // Il venerdì notte del IV anno (da gennaio 2027) non è collegato alla domenica.
      drafts.push({ slot: 'PS_NOTTE', idx: 0, years: nightYears(night[0]), ...(vNight(date) && wd === 5 && { blockAhead: [[], ['PS_ALTI_M', 'PS_ALTI_P']] }) });
    }
    // Secondo posto. Mar/gio gennaio–aprile 2027: un IV anno scelto per ultimo, solo se libero; altrimenti ruota comune.
    drafts.push({ slot: 'PS_NOTTE', idx: 1, years: nightYears(night[1]), ...(isIvSecondNight(date) && { lastPass: true }) });
  };

  const festivo = isFestivoFeriale(date);
  if (isWeekend(date) || festivo) {
    // Weekend, e festivo infrasettimanale con lo schema del sabato: 12h, senza autonomo, ambulatorio,
    // Ped Urg del III anno né reparti facoltativi. Il festivo non continua il weekend: nessun collegamento.
    const sunday = wd === 0;
    // Sabato dopo un venerdì festivo: il blocco Ped Urg parte dal sabato.
    const afterFestivo = wd === 6 && isFestivoFeriale(addDays(date, -1));
    // V anno agli alti 12h. Chi fa il sabato fa la notte di domenica (se la domenica la notte è del V anno);
    // la domenica tocca a chi ha fatto la notte di venerdì (mai la stessa persona del sabato).
    drafts.push(
      sunday
        ? { slot: 'PS_ALTI_M', idx: 0, years: V, alsoSlots: ['PS_ALTI_P'], notPrevDay: true, ...(vNight(addDays(date, -2)) && { prevDaySlot: 'PS_NOTTE', prevDays: 2 }) }
        : { slot: 'PS_ALTI_M', idx: 0, years: V, alsoSlots: ['PS_ALTI_P'], ...(!festivo && vNight(addDays(date, 1)) && { blockAhead: [['PS_NOTTE']] }) },
    );
    // III anno: uno agli alti e uno ai verdi, 12h ciascuno; la domenica si scambiano.
    drafts.push({ slot: 'PS_ALTI_M', idx: 1, years: [3], alsoSlots: ['PS_ALTI_P'], prevDaySlot: sunday ? 'PS_VERDI_M' : undefined });
    // L'autonomo nel weekend non c'è.
    drafts.push({ slot: 'PS_VERDI_M', idx: 0, years: [3], alsoSlots: ['PS_VERDI_P'], prevDaySlot: sunday ? 'PS_ALTI_M' : undefined });
    pushNights();
    // OBI 12h: la stessa persona sabato e domenica (weekend di OBI, a rotazione tra i V anno); nel festivo da solo.
    drafts.push(
      festivo
        ? { slot: 'OBI_M', idx: 0, years: V, alsoSlots: ['OBI_P'] }
        : sunday
          ? { slot: 'OBI_M', idx: 0, years: V, alsoSlots: ['OBI_P'], prevDaySlot: 'OBI_M' }
          : { slot: 'OBI_M', idx: 0, years: V, alsoSlots: ['OBI_P'], blockAhead: [['OBI_M', 'OBI_P']], planBlock: true },
    );
    // Ped Urg 12h: una sola persona per mattina e pomeriggio.
    // Blocco Ped Urg del IV anno: stessa persona da venerdì pomeriggio a lunedì mattina (dal sabato se il venerdì è festivo,
    // fino alla domenica se il lunedì è festivo).
    drafts.push(
      festivo
        ? { slot: 'PEDU_M', idx: 0, years: [4], alsoSlots: ['PEDU_P'] }
        : afterFestivo
          ? { slot: 'PEDU_M', idx: 0, years: [4], alsoSlots: ['PEDU_P'], blockAhead: peduBlockAhead(date, 1), planBlock: true }
          : { slot: 'PEDU_M', idx: 0, years: [4], alsoSlots: ['PEDU_P'], prevDaySlot: sunday ? 'PEDU_M' : 'PEDU_P' },
    );
  } else {
    for (const f of ['M', 'P'] as const) {
      const { alti, verdi, auto } = PS_FERIALE[wd][f];
      alti.forEach((y, idx) => drafts.push({ slot: `PS_ALTI_${f}`, idx, years: who(y) }));
      drafts.push({ slot: `PS_AUTO_${f}`, idx: 0, years: who(auto) });
      drafts.push({ slot: `PS_VERDI_${f}`, idx: 0, years: who(verdi) });
    }
    pushNights();
    drafts.push({ slot: 'OBI_M', idx: 0, years: V });
    drafts.push({ slot: 'OBI_P', idx: 0, years: V });
    drafts.push({ slot: 'PEDU_M', idx: 0, years: [4], prevDaySlot: wd === 1 ? 'PEDU_M' : undefined });
    drafts.push({ slot: 'PEDU_M', idx: 1, years: [3] });
    drafts.push({
      slot: 'PEDU_P',
      idx: 0,
      years: [4],
      ...(wd === 5 && { blockAhead: peduBlockAhead(date, 0), planBlock: true }),
    });
    // Ambulatorio solo giovedì e venerdì
    if (wd === 4 || wd === 5) drafts.push({ slot: 'AMB', idx: 0, years: [3] });
    // PS turno lungo (12–18): facoltativo, lun–ven (non nei festivi), V o IV anno, solo a mano.
    drafts.push({ slot: 'PS_LUNGO', idx: 0, years: [5, 4], manualOnly: true });
    // Reparti facoltativi: V o IV anno, a mano.
    for (const slot of OPTIONAL_WARDS) drafts.push({ slot, idx: 0, years: [5, 4], manualOnly: true });
  }

  drafts.push({ slot: 'BAMBI', idx: 0, years: [3, 4, 5], manualOnly: true });

  return drafts.map((d) => ({
    date,
    alsoSlots: [],
    // Se nessuno è disponibile, "Ruota comune" dove può coprire (notti). Un posto senza anni è della ruota comune.
    ruotaFallback: ruotaCanCover(d.slot, date),
    manualOnly: false,
    label: SLOT_INFO[d.slot].label,
    ...d,
    years: d.years.filter((y) => yearCanCover(y, d.slot)),
  }));
}

/**
 * Tipologie di turno (caselle della scheda Persone) che le regole danno a ogni anno di corso, da una settimana tipo:
 * 'yes' di norma, 'end' solo dopo l'uscita del V anno (ultimi giorni di ottobre), 'manual' solo a mano (turno lungo:
 * la casella vale per gli avvisi, non per il bilanciamento), assente = mai.
 */
export type CoverRule = 'yes' | 'end' | 'manual';
export const YEAR_COVER_GROUPS: Record<Year, Partial<Record<CoverGroup, CoverRule>>> = (() => {
  const out: Record<Year, Partial<Record<CoverGroup, CoverRule>>> = { 3: {}, 4: {}, 5: {} };
  for (const vPresent of [true, false]) {
    for (let i = 0; i < 7; i++) {
      for (const pos of buildDemand(addDays('2026-11-02', i), { vPresent })) {
        const g = coverGroupOf(SLOT_INFO[pos.slot].family);
        if (!g) continue;
        for (const y of pos.years) {
          if (pos.manualOnly) out[y][g] ??= 'manual';
          else if (!out[y][g] || out[y][g] === 'manual') out[y][g] = vPresent ? 'yes' : 'end';
        }
      }
    }
  }
  return out;
})();
