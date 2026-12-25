import { describe, expect, it } from 'vitest';
import {
  ALL_COVERS,
  EXTERNAL,
  YEAR_COVER_GROUPS,
  OPTIONAL_WARDS,
  OUTSIDE_BALANCE,
  RUOTA,
  academicYearOf,
  addDays,
  buildDemand,
  countAssignments,
  countExtras,
  countWeekends,
  easter,
  festiviBetween,
  festivoName,
  isFestivoFeriale,
  isPerson,
  daysOfMonth,
  isWeekend,
  keyOf,
  makeRoster,
  presenceCredit,
  monthsOfAcademicYear,
  nightPlan,
  ruotaCanCover,
  weekendCycle,
  suggestMonth,
  validate,
  weekStart,
  weekday,
  type Assignment,
} from '../src';
import { exampleInput } from './fixtures';

const YEARS = new Map(exampleInput().enrollments.map((e) => [e.personId, e.year as number]));
const yearOf = (id: string) => YEARS.get(id) ?? 0;

describe('date e anno di specializzazione', () => {
  it("l'anno va da novembre a ottobre", () => {
    expect(academicYearOf('2026-11-01')).toBe('2026/27');
    expect(academicYearOf('2027-10-31')).toBe('2026/27');
    expect(academicYearOf('2027-11-01')).toBe('2027/28');
    expect(monthsOfAcademicYear('2026/27')[0]).toBe('2026-11');
    expect(monthsOfAcademicYear('2026/27')[11]).toBe('2027-10');
  });
});

describe('regole per anno (domanda giornaliera)', () => {
  const ctx = { vPresent: true };

  it('notti feriali: lun/mer/ven V + ruota comune, mar/gio V + IV', () => {
    const week = Array.from({ length: 5 }, (_, i) => addDays('2026-11-02', i)); // lun → ven
    const night = (d: string, idx: number) => buildDemand(d, ctx).find((p) => p.slot === 'PS_NOTTE' && p.idx === idx)!;
    expect(week.map((d) => night(d, 0).years)).toEqual(week.map(() => [5]));
    expect(week.map((d) => night(d, 1).years)).toEqual([[], [4], [], [4], []]);
    expect(week.map((d) => night(d, 1).manualOnly)).toEqual(week.map(() => false));
  });

  it('gennaio–aprile 2027: mar/gio IV + IV (il secondo per ultimo, se libero); venerdì prima dei weekend 2 e 4 del ciclo IV + ruota comune', () => {
    const night = (d: string, idx: number) => buildDemand(d, ctx).find((p) => p.slot === 'PS_NOTTE' && p.idx === idx)!;
    // Dicembre come prima.
    expect(nightPlan('2026-12-29')).toEqual([5, 4]); // mar
    expect(nightPlan('2026-12-18')).toEqual([5, 'R']); // ven prima del weekend 2 del ciclo
    // Settimana dall'11 gennaio 2027: lun → ven.
    const week = Array.from({ length: 5 }, (_, i) => addDays('2027-01-11', i));
    expect(week.map((d) => night(d, 0).years)).toEqual([[5], [4], [5], [4], [5]]);
    expect(week.map((d) => night(d, 1).years)).toEqual([[], [4], [], [4], []]);
    expect(week.map((d) => [night(d, 1).manualOnly, !!night(d, 1).lastPass, night(d, 1).ruotaFallback])).toEqual([
      [false, false, true], [false, true, true], [false, false, true], [false, true, true], [false, false, true],
    ]);
    expect(night('2026-12-29', 1).lastPass).toBeFalsy(); // dicembre: come prima
    // Ven 15/1 (weekend 3 del ciclo): V; 8/1 e 22/1 (weekend 2 e 4): IV; 29/1 (weekend 1): V. 1/1 super festivo: V + IV.
    expect(['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29'].map((d) => nightPlan(d))).toEqual([
      [5, 4], [4, 'R'], [5, 'R'], [4, 'R'], [5, 'R'],
    ]);
    // Venerdì del IV: niente collegamento con gli alti della domenica.
    expect(night('2027-01-08', 0).blockAhead).toBeUndefined();
    expect(buildDemand('2027-01-10', ctx).find((p) => p.slot === 'PS_ALTI_M' && p.idx === 0)!.prevDaySlot).toBeUndefined();
    expect(night('2027-01-15', 0).blockAhead).toEqual([[], ['PS_ALTI_M', 'PS_ALTI_P']]);
    expect(buildDemand('2027-01-17', ctx).find((p) => p.slot === 'PS_ALTI_M' && p.idx === 0)!.prevDaySlot).toBe('PS_NOTTE');
    // Fino al 30 aprile; da maggio di nuovo le regole di prima.
    expect(nightPlan('2027-04-29')).toEqual([4, 4]); // gio
    expect(nightPlan('2027-04-30')).toEqual([4, 'R']); // ven prima del weekend 2 del ciclo
    expect(nightPlan('2027-05-04')).toEqual([5, 4]); // mar
    expect(nightPlan('2027-05-14')).toEqual([5, 'R']); // ven prima del weekend 4 del ciclo
  });

  it('notti del weekend: ciclo continuo V + IV, IV + ruota, V + IV, V + ruota (non riparte a ogni mese)', () => {
    const nights = (d: string) => buildDemand(d, ctx).filter((p) => p.slot === 'PS_NOTTE').map((p) => p.years);
    // La domenica 1 novembre appartiene al weekend di sabato 31 ottobre, l'ultimo del ciclo prima del 7 novembre.
    expect(weekendCycle('2026-11-01')).toBe(3);
    expect(nights('2026-11-01')).toEqual([[5], []]);
    // 5 dicembre: il ciclo riparte dopo il 28 novembre (V + ruota), non dal "primo weekend del mese".
    expect(weekendCycle('2026-12-05')).toBe(0);
    expect(weekendCycle('2027-01-02')).toBe(0);
    expect(weekendCycle('2027-01-30')).toBe(0);
    for (const [sat, exp] of [['2026-11-07', [[5], [4]]], ['2026-11-14', [[4], []]], ['2026-11-21', [[5], [4]]], ['2026-11-28', [[5], []]]] as const) {
      expect(nights(sat)).toEqual(exp);
      expect(nights(addDays(sat, 1))).toEqual(exp);
    }
    // Senza V anno di notte la domenica non è collegata agli alti del sabato.
    expect(buildDemand('2026-11-15', ctx).find((p) => p.slot === 'PS_NOTTE')!.prevDaySlot).toBeUndefined();
    expect(buildDemand('2026-11-14', ctx).find((p) => p.slot === 'PS_ALTI_M' && p.idx === 0)!.blockAhead).toBeUndefined();
  });

  it('super festivi: la notte solo IV e V, senza ruota comune', () => {
    for (const d of ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-31', '2027-01-01']) {
      const n = buildDemand(d, ctx).filter((p) => p.slot === 'PS_NOTTE');
      expect(n.map((p) => p.years)).toEqual([[5], [4]]);
      expect(n.some((p) => p.ruotaFallback)).toBe(false);
      expect(ruotaCanCover('PS_NOTTE', d)).toBe(false);
    }
  });

  it('OBI mattina e pomeriggio sempre al V anno (anche il lunedì)', () => {
    for (const date of daysOfMonth('2026-11')) {
      for (const p of buildDemand(date, ctx).filter((x) => x.slot.startsWith('OBI'))) expect(p.years).toEqual([5]);
    }
  });

  it('feriali: schema PS per giorno (alti, verdi, autonomo)', () => {
    const years = (date: string, slot: string, idx = 0) => buildDemand(date, ctx).find((p) => p.slot === slot && p.idx === idx)?.years;
    const ps = (date: string, f: 'M' | 'P') => [years(date, `PS_ALTI_${f}`), years(date, `PS_ALTI_${f}`, 1), years(date, `PS_VERDI_${f}`), years(date, `PS_AUTO_${f}`)];
    // [alti, alti, verdi, autonomo]
    expect(ps('2026-11-02', 'M')).toEqual([[5], [3], [4], [5]]); // lun
    expect(ps('2026-11-02', 'P')).toEqual([[5], [4], [3], [5]]);
    expect(ps('2026-11-03', 'M')).toEqual([[5], [4], [3], [5]]); // mar
    expect(ps('2026-11-03', 'P')).toEqual([[5], [3], [4], [5]]);
    expect(ps('2026-11-04', 'M')).toEqual([[5], [3], [4], [5]]); // mer
    expect(ps('2026-11-04', 'P')).toEqual([[5], [4], [3], [5]]);
    expect(ps('2026-11-05', 'M')).toEqual([[5], [4], [3], [5]]); // gio
    expect(ps('2026-11-05', 'P')).toEqual([[5], [3], [4], [5]]);
    expect(ps('2026-11-06', 'M')).toEqual([[5], [5], [4], [5]]); // ven: 3 V anno
    expect(ps('2026-11-06', 'P')).toEqual([[5], [4], [3], [5]]); // ven: alti V + IV
  });

  it('ogni posto ha un anno (tranne Bambi e reparti facoltativi, a mano, e la ruota comune)', () => {
    for (const date of daysOfMonth('2026-11')) {
      const d = buildDemand(date, ctx);
      expect(d.filter((p) => p.manualOnly && !OUTSIDE_BALANCE.includes(p.slot) && p.slot !== 'PS_LUNGO')).toEqual([]);
      for (const p of d.filter((x) => !x.years.length)) expect([p.slot, p.idx, p.ruotaFallback]).toEqual(['PS_NOTTE', 1, true]);
    }
  });

  it('ambulatorio solo giovedì e venerdì', () => {
    for (const date of daysOfMonth('2026-11')) {
      const amb = buildDemand(date, ctx).some((p) => p.slot === 'AMB');
      expect(amb).toBe(weekday(date) === 4 || weekday(date) === 5);
    }
  });

  it('weekend: Ped Urg 12h a un IV anno, PS alti V + III, verdi III, niente autonomo; tutti 12h', () => {
    const d = buildDemand('2026-11-08', ctx); // domenica
    const pedu = d.find((p) => p.slot === 'PEDU_M')!;
    expect(pedu.alsoSlots).toEqual(['PEDU_P']);
    expect(d.find((p) => p.slot === 'PEDU_P')).toBeUndefined();
    const v = d.find((p) => p.slot === 'PS_ALTI_M' && p.idx === 0)!;
    expect([v.years, v.alsoSlots, v.notPrevDay, v.prevDaySlot, v.prevDays]).toEqual([[5], ['PS_ALTI_P'], true, 'PS_NOTTE', 2]);
    expect(d.some((p) => p.slot.startsWith('PS_AUTO'))).toBe(false);
    expect(d.find((p) => p.slot === 'PS_NOTTE' && p.idx === 0)!.prevDaySlot).toBe('PS_ALTI_M');
    expect(d.find((p) => p.slot === 'PS_ALTI_P')).toBeUndefined();
    const alti = d.find((p) => p.slot === 'PS_ALTI_M' && p.idx === 1)!;
    const verdi = d.find((p) => p.slot === 'PS_VERDI_M')!;
    expect([alti.years, alti.alsoSlots, alti.prevDaySlot]).toEqual([[3], ['PS_ALTI_P'], 'PS_VERDI_M']);
    expect([verdi.years, verdi.alsoSlots, verdi.prevDaySlot]).toEqual([[3], ['PS_VERDI_P'], 'PS_ALTI_M']);
    const sat = buildDemand('2026-11-07', ctx);
    expect(sat.some((p) => p.slot.startsWith('PS_') && (p.prevDaySlot || p.notPrevDay))).toBe(false);
    expect(sat.find((p) => p.slot === 'PS_ALTI_M' && p.idx === 0)!.alsoSlots).toEqual(['PS_ALTI_P']);
    expect(buildDemand('2026-11-06', ctx).find((p) => p.slot === 'PS_NOTTE' && p.idx === 0)!.blockAhead).toEqual([[], ['PS_ALTI_M', 'PS_ALTI_P']]); // ven
  });

  it('Ped Urg mattina: un IV e un III anno nei feriali, solo il IV nel weekend', () => {
    for (const date of daysOfMonth('2026-11')) {
      const pm = buildDemand(date, ctx).filter((p) => p.slot === 'PEDU_M');
      const we = weekday(date) === 0 || weekday(date) === 6;
      expect(pm.map((p) => p.years)).toEqual(we ? [[4]] : [[4], [3]]);
    }
  });

  it('Ped Urg: blocco del IV anno da venerdì pomeriggio a lunedì mattina', () => {
    const pos = (date: string, slot: string) => buildDemand(date, ctx).find((p) => p.slot === slot && p.idx === 0)!;
    expect(pos('2026-11-06', 'PEDU_P').blockAhead).toEqual([['PEDU_M', 'PEDU_P'], ['PEDU_M', 'PEDU_P'], ['PEDU_M']]); // ven
    expect(pos('2026-11-07', 'PEDU_M').prevDaySlot).toBe('PEDU_P'); // sab
    expect(pos('2026-11-08', 'PEDU_M').prevDaySlot).toBe('PEDU_M'); // dom
    expect(pos('2026-11-09', 'PEDU_M').prevDaySlot).toBe('PEDU_M'); // lun
    expect(pos('2026-11-10', 'PEDU_M').prevDaySlot).toBeUndefined(); // mar
    expect(pos('2026-11-05', 'PEDU_P').blockAhead).toBeUndefined(); // gio
  });

  it('OBI del V anno anche nel weekend: una sola persona per 12h, la stessa sabato e domenica', () => {
    const d = buildDemand('2026-11-08', ctx); // domenica
    const obi = d.find((p) => p.slot === 'OBI_M')!;
    expect([obi.years, obi.alsoSlots]).toEqual([[5], ['OBI_P']]);
    expect(d.find((p) => p.slot === 'OBI_P')).toBeUndefined();
    expect(obi.prevDaySlot).toBe('OBI_M');
    expect(buildDemand('2026-11-07', ctx).find((p) => p.slot === 'OBI_M')!.planBlock).toBe(true); // sab
    expect(buildDemand('2026-11-03', ctx).find((p) => p.slot === 'OBI_M')!.alsoSlots).toEqual([]); // mar: M e P separati
  });

  it('ruota comune: notti lun–ven (anche come ripiego) e notti dei weekend con la ruota comune', () => {
    for (const date of daysOfMonth('2026-11')) {
      for (const p of buildDemand(date, ctx)) {
        const wd = weekday(date);
        expect(p.ruotaFallback).toBe(p.slot === 'PS_NOTTE' && ((wd >= 1 && wd <= 5) || [1, 3].includes(weekendCycle(date))));
      }
    }
  });

  it('senza V anno i suoi turni passano a IV e III, ma il III non fa OBI', () => {
    const d = buildDemand('2027-10-29', { vPresent: false }); // ven
    expect(d.find((p) => p.slot === 'PS_ALTI_M' && p.idx === 0)!.years).toEqual([4, 3]);
    expect(d.find((p) => p.slot === 'PS_AUTO_P')!.years).toEqual([4, 3]);
    expect(d.find((p) => p.slot === 'PS_NOTTE' && p.idx === 0)!.years).toEqual([4, 3]);
    expect(d.find((p) => p.slot === 'OBI_P')!.years).toEqual([4]);
  });
});

describe('motore', () => {
  const input = exampleInput();
  const res = suggestMonth(input);
  const byPersonDay = new Map<string, Assignment[]>();
  for (const a of res.assignments) {
    if (a.who === RUOTA) continue;
    const k = `${a.who}|${a.date}`;
    byPersonDay.set(k, [...(byPersonDay.get(k) ?? []), a]);
  }

  it('la ruota comune compare solo dove la regola la prevede (secondo posto di notte)', () => {
    const ruota = res.assignments.filter((x) => x.who === RUOTA);
    for (const a of ruota) expect([a.slot, a.idx, nightPlan(a.date)[1]]).toEqual(['PS_NOTTE', 1, 'R']);
    const expected = daysOfMonth('2026-11').filter((d) => nightPlan(d)[1] === 'R');
    expect(ruota.map((a) => a.date).sort()).toEqual(expected);
  });

  it('un solo turno al giorno (i 12h del weekend contano come uno)', () => {
    const pairs = [
      ['PEDU_M', 'PEDU_P'],
      ['PS_ALTI_M', 'PS_ALTI_P'],
      ['PS_VERDI_M', 'PS_VERDI_P'],
      ['PS_AUTO_M', 'PS_AUTO_P'],
      ['OBI_M', 'OBI_P'],
    ].map((x) => x.join());
    for (const list of byPersonDay.values()) {
      if (list.length === 1) continue;
      expect(pairs).toContain(list.map((a) => a.slot).sort().join());
      expect(weekday(list[0].date) === 0 || weekday(list[0].date) === 6).toBe(true);
    }
  });

  it('Ped Urg: stessa persona da venerdì pomeriggio a lunedì mattina, poi smonto il martedì', () => {
    const who = (date: string, slot: string) => res.assignments.find((a) => a.date === date && a.slot === slot && a.idx === 0)?.who;
    for (const fri of daysOfMonth('2026-11').filter((d) => weekday(d) === 5)) {
      const p = who(fri, 'PEDU_P');
      expect(yearOf(p!)).toBe(4);
      for (const i of [1, 2]) {
        expect(who(addDays(fri, i), 'PEDU_M')).toBe(p);
        expect(who(addDays(fri, i), 'PEDU_P')).toBe(p);
      }
      expect(who(addDays(fri, 3), 'PEDU_M')).toBe(p);
      expect(byPersonDay.get(`${p}|${addDays(fri, 4)}`)).toBeUndefined();
    }
  });

  it('weekend: il V anno fa gli alti 12h e la domenica cambia persona', () => {
    const who = (date: string, slot: string) => res.assignments.find((a) => a.date === date && a.slot === slot && a.idx === 0)?.who;
    for (const sun of daysOfMonth('2026-11').filter((d) => weekday(d) === 0 && d > '2026-11-01')) {
      const sat = addDays(sun, -1);
      for (const d of [sat, sun]) {
        expect(yearOf(who(d, 'PS_ALTI_M')!)).toBe(5);
        expect(who(d, 'PS_ALTI_P')).toBe(who(d, 'PS_ALTI_M'));
      }
      expect(who(sun, 'PS_ALTI_M')).not.toBe(who(sat, 'PS_ALTI_M'));
    }
  });

  it('weekend del V anno: notte di venerdì → domenica alti 12h; alti del sabato → notte di domenica', () => {
    const who = (date: string, slot: string, idx = 0) => res.assignments.find((a) => a.date === date && a.slot === slot && a.idx === idx)?.who;
    for (const sat of daysOfMonth('2026-11').filter((d) => weekday(d) === 6)) {
      const fri = addDays(sat, -1);
      const sun = addDays(sat, 1);
      expect(who(sun, 'PS_ALTI_M')).toBe(who(fri, 'PS_NOTTE'));
      const [first, second] = nightPlan(sat);
      if (first === 5) expect(who(sun, 'PS_NOTTE')).toBe(who(sat, 'PS_ALTI_M'));
      for (const d of [sat, sun]) {
        expect(yearOf(who(d, 'PS_NOTTE')!)).toBe(first);
        if (second === 'R') expect(who(d, 'PS_NOTTE', 1)).toBe(RUOTA);
        else expect(yearOf(who(d, 'PS_NOTTE', 1)!)).toBe(second);
      }
    }
  });

  it('OBI del weekend: stessa persona sabato e domenica, diversa ogni weekend, poi smonto il lunedì', () => {
    const who = (date: string, slot: string) => res.assignments.find((a) => a.date === date && a.slot === slot && a.idx === 0)?.who;
    const sats = daysOfMonth('2026-11').filter((d) => weekday(d) === 6);
    const obi = sats.map((sat) => who(sat, 'OBI_M'));
    for (const [i, sat] of sats.entries()) {
      expect(who(addDays(sat, 1), 'OBI_M')).toBe(obi[i]);
      expect(byPersonDay.get(`${obi[i]}|${addDays(sat, 2)}`)).toBeUndefined();
    }
    expect(new Set(obi).size).toBe(sats.length);
  });

  it('con lo storico i weekend di OBI vanno prima a chi non ne ha fatti', () => {
    const ids = input.enrollments.filter((e) => e.year === 5).map((e) => e.personId);
    const done = ids.slice(0, 9);
    const extraHistory = Object.fromEntries(done.map((id) => [id, { weekend: 0, blocks: 0, obiWeekends: 1 }]));
    const r = suggestMonth({ ...input, extraHistory });
    const obi = r.assignments.filter((a) => a.slot === 'OBI_M' && weekday(a.date) === 6).map((a) => a.who);
    expect(obi.some((id) => done.includes(id))).toBe(false);
  });

  it('il V anno può fare 12h il sabato e la notte di domenica', () => {
    for (const s of ['PS_ALTI', 'OBI'] as const) {
      const ws = validate(input, [
        { date: '2026-11-07', slot: `${s}_M`, idx: 0, who: 'alfa', source: 'manual' },
        { date: '2026-11-07', slot: `${s}_P`, idx: 0, who: 'alfa', source: 'manual' },
        { date: '2026-11-08', slot: 'PS_NOTTE', idx: 0, who: 'alfa', source: 'manual' },
      ]);
      expect(ws.filter((w) => w.personId)).toEqual([]);
    }
  });

  it('segnala un turno da 12h diviso tra due persone', () => {
    const ws = validate(input, [
      { date: '2026-11-07', slot: 'OBI_M', idx: 0, who: 'alfa', source: 'manual' },
      { date: '2026-11-07', slot: 'OBI_P', idx: 0, who: 'bravo', source: 'manual' },
    ]);
    // Diviso a mano: avviso (una sostituzione voluta), non errore.
    const errs = ws.filter((w) => w.message === 'Turno da 12h diviso tra due persone' && w.level === 'warn').map((w) => [w.slot, w.personId]);
    expect(errs).toEqual([
      ['OBI_M', 'alfa'],
      ['OBI_P', 'bravo'],
    ]);
  });

  it('segnala il V anno uguale sabato e domenica agli alti', () => {
    const ws = validate(input, [
      { date: '2026-11-07', slot: 'PS_ALTI_M', idx: 0, who: 'alfa', source: 'manual' },
      { date: '2026-11-07', slot: 'PS_ALTI_P', idx: 0, who: 'alfa', source: 'manual' },
      { date: '2026-11-08', slot: 'PS_ALTI_M', idx: 0, who: 'alfa', source: 'manual' },
    ]);
    const errs = ws.filter((w) => w.level === 'error');
    expect(errs.map((w) => [w.date, w.message])).toEqual([['2026-11-08', 'Stessa persona del giorno prima: la domenica cambia']]);
  });

  it('weekend: i due III anno del PS si scambiano alti e verdi la domenica', () => {
    const who = (date: string, slot: string, idx: number) => res.assignments.find((a) => a.date === date && a.slot === slot && a.idx === idx)?.who;
    for (const sun of daysOfMonth('2026-11').filter((d) => weekday(d) === 0 && d > '2026-11-01')) {
      const sat = addDays(sun, -1);
      expect(who(sun, 'PS_ALTI_M', 1)).toBe(who(sat, 'PS_VERDI_M', 0));
      expect(who(sun, 'PS_VERDI_M', 0)).toBe(who(sat, 'PS_ALTI_M', 1));
    }
  });

  it('dopo la notte non si lavora il giorno dopo', () => {
    for (const a of res.assignments.filter((x) => x.slot === 'PS_NOTTE' && x.who !== RUOTA)) {
      expect(byPersonDay.get(`${a.who}|${addDays(a.date, 1)}`)).toBeUndefined();
    }
  });

  it('rispetta gli anni di corso e i vincoli del III anno', () => {
    for (const a of res.assignments) {
      if (a.who === RUOTA) continue;
      if (yearOf(a.who) === 3) expect(['PEDU_P', 'OBI_M', 'OBI_P']).not.toContain(a.slot);
      if (a.slot.startsWith('PEDU')) expect(yearOf(a.who)).toBe(a.slot === 'PEDU_M' && a.idx === 1 ? 3 : 4);
    }
  });

  it('le notti del V anno sono distribuite in modo bilanciato tra le persone del V anno', () => {
    const nights: Record<string, number> = {};
    for (const a of res.assignments) if (a.slot === 'PS_NOTTE' && yearOf(a.who) === 5) nights[a.who] = (nights[a.who] ?? 0) + 1;
    const values = Object.values(nights);
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(2);
  });

  it('rispetta le assenze', () => {
    const withAbsence = exampleInput({
      absences: [
        { personId: 'kilo', date: '2026-11-02', kind: 'F' },
        { personId: 'lima', date: '2026-11-02', kind: 'noM' },
      ],
    });
    const r = suggestMonth(withAbsence);
    const onDay = r.assignments.filter((a) => a.date === '2026-11-02');
    expect(onDay.some((a) => a.who === 'kilo')).toBe(false);
    expect(onDay.some((a) => a.who === 'lima' && a.slot.endsWith('_M'))).toBe(false);
  });

  it('rispetta no notte e le disponibilità a una sola fascia', () => {
    const inp = exampleInput({
      absences: [
        { personId: 'alfa', date: '2026-11-03', kind: 'noN' },
        { personId: 'bravo', date: '2026-11-03', kind: 'soloM' },
        { personId: 'charlie', date: '2026-11-03', kind: 'soloP' },
        { personId: 'delta', date: '2026-11-03', kind: 'soloN' },
      ],
    });
    const roster = makeRoster(inp);
    expect(roster.unavailable('alfa', '2026-11-03', 'N')).toBe('no notte');
    expect(roster.unavailable('alfa', '2026-11-03', 'M')).toBeNull();
    expect(roster.unavailable('bravo', '2026-11-03', 'M')).toBeNull();
    expect(roster.unavailable('bravo', '2026-11-03', 'P')).toBe('solo mattina');
    expect(roster.unavailable('charlie', '2026-11-03', 'M')).toBe('solo pomeriggio');
    expect(roster.unavailable('delta', '2026-11-03', 'P')).toBe('solo notte');
    expect(roster.unavailable('delta', '2026-11-03', 'N')).toBeNull();

    const onDay = suggestMonth(inp).assignments.filter((a) => a.date === '2026-11-03');
    const fascia = (s: string) => (s === 'PS_NOTTE' ? 'N' : s.endsWith('_P') ? 'P' : 'M');
    expect(onDay.some((a) => a.who === 'alfa' && fascia(a.slot) === 'N')).toBe(false);
    expect(onDay.some((a) => a.who === 'bravo' && fascia(a.slot) !== 'M')).toBe(false);
    expect(onDay.some((a) => a.who === 'charlie' && fascia(a.slot) !== 'P')).toBe(false);
    expect(onDay.some((a) => a.who === 'delta' && fascia(a.slot) !== 'N')).toBe(false);
  });

  it('non tocca le assegnazioni manuali', () => {
    const locked: Assignment = { date: '2026-11-03', slot: 'PEDU_M', idx: 0, who: 'kilo', source: 'manual' };
    const r = suggestMonth(exampleInput({ locked: [locked] }));
    expect(r.assignments.some((a) => keyOf(a) === keyOf(locked))).toBe(false);
    expect(r.assignments.some((a) => a.date === '2026-11-03' && a.who === 'kilo')).toBe(false);
  });

  it('chi entra a metà mese non è assegnato prima del suo ingresso', () => {
    const base = exampleInput();
    const r = suggestMonth({
      ...base,
      people: [...base.people, { id: 'zulu', name: 'Zulu', bambiInterest: false }],
      enrollments: [...base.enrollments, { personId: 'zulu', academicYear: '2026/27', year: 4, activeFrom: '2026-11-16' }],
    });
    const zulu = r.assignments.filter((a) => a.who === 'zulu');
    expect(zulu.length).toBeGreaterThan(0);
    expect(zulu.every((a) => a.date >= '2026-11-16')).toBe(true);
  });

  it('con 14 V, 8 IV e 6 III anno novembre non ha posti scoperti', () => {
    expect(res.holes).toEqual([]);
    // Nessuna ruota comune di ripiego: solo dove la regola la prevede.
    expect(res.assignments.some((a) => a.who === RUOTA && a.idx === 0)).toBe(false);
  });

  it("eccezione personale: chi è escluso dall'OBI non lo riceve", () => {
    const base = exampleInput();
    const out = ['alfa', 'bravo', 'charlie'];
    const people = base.people.map((p) => (out.includes(p.id) ? { ...p, noObi: true } : p));
    const r = suggestMonth({ ...base, people });
    expect(r.assignments.some((a) => a.slot.startsWith('OBI') && out.includes(a.who))).toBe(false);
    expect(r.holes).toEqual([]);
    const ws = validate({ ...base, people }, [{ date: '2026-11-04', slot: 'OBI_M', idx: 0, who: 'alfa', source: 'manual' }]);
    expect(ws.find((w) => w.personId === 'alfa')?.level).toBe('warn');
  });

  it('turni che copre (scheda Persone): chi copre solo OBI riceve solo OBI, senza farne più degli altri', () => {
    const base = exampleInput();
    const vIds = base.enrollments.filter((e) => e.year === 5).map((e) => e.personId);
    const only = vIds[0];
    const enrollments = base.enrollments.map((e) => (e.personId === only ? { ...e, covers: ['OBI' as const] } : e));
    const r = suggestMonth({ ...base, enrollments });
    const mine = r.assignments.filter((a) => a.who === only);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((a) => a.slot.startsWith('OBI'))).toBe(true);
    expect(r.holes).toEqual([]);
    // Non più OBI del V anno che ne fa di più tra gli altri, più un weekend di OBI (2 giorni × 2 turni).
    const obi = (p: string) => r.assignments.filter((a) => a.who === p && a.slot.startsWith('OBI')).length;
    const maxOthers = Math.max(...vIds.filter((p) => p !== only).map(obi));
    expect(obi(only)).toBeLessThanOrEqual(maxOthers + 4);
    // A mano resta possibile, con un avviso.
    const ws = validate({ ...base, enrollments }, [{ date: '2026-11-04', slot: 'PS_NOTTE', idx: 0, who: only, source: 'manual' }]);
    expect(ws.find((w) => w.personId === only && w.message.startsWith('Scheda Persone'))?.level).toBe('warn');
  });

  it('turni che copre: una casella tolta per un turno che il suo anno non fa non cambia il bilanciamento', () => {
    const base = exampleInput();
    const v = base.enrollments.find((e) => e.year === 5)!.personId;
    const iii = base.enrollments.find((e) => e.year === 3)!.personId;
    const enrollments = base.enrollments.map((e) =>
      e.personId === v ? { ...e, covers: ['PS' as const, 'NOTTE' as const, 'OBI' as const] } : e.personId === iii ? { ...e, covers: ['PS' as const, 'PEDU' as const, 'AMB' as const] } : e,
    );
    const roster = makeRoster({ ...base, enrollments });
    // V anno senza Ped Urg/Ambulatorio: non li fa mai. III anno senza notte: la fa solo dopo l'uscita del V anno.
    expect(roster.restricted(v, '2026-11-10')).toBe(false);
    expect(roster.restricted(iii, '2026-11-10')).toBe(false);
    expect(roster.excludedFrom(iii, '2026-11-10', ['PS_NOTTE'])).toBe('non copre Notte PS');
  });

  it('il calendario suggerito non ha errori di validazione', () => {
    const errors = validate(input, res.assignments).filter((w) => w.level === 'error');
    expect(errors).toEqual([]);
  });

  it('di norma al massimo una notte a settimana (lun–dom) per persona', () => {
    const perWeek = new Map<string, number>();
    for (const a of res.assignments) {
      if (a.slot !== 'PS_NOTTE' || a.who === RUOTA) continue;
      const k = `${a.who}|${weekStart(a.date)}`;
      perWeek.set(k, (perWeek.get(k) ?? 0) + 1);
    }
    expect([...perWeek].filter(([, n]) => n > 1)).toEqual([]);
  });

  it('segnala due notti nella stessa settimana', () => {
    const v = input.enrollments.find((e) => e.year === 5)!.personId;
    const nights: Assignment[] = ['2026-11-02', '2026-11-05'].map((date) => ({ date, slot: 'PS_NOTTE', idx: 0, who: v, source: 'manual' }));
    const ws = validate(input, nights).filter((w) => w.message.startsWith('Più di una notte'));
    expect(ws.map((w) => w.date)).toEqual(['2026-11-05']);
  });

  it('V anno: al massimo 2 weekend nel mese (anche una sola giornata conta)', () => {
    const ids = input.enrollments.filter((e) => e.year === 5).map((e) => e.personId);
    for (const id of ids) {
      expect(countWeekends(res.assignments.filter((a) => a.who === id && isWeekend(a.date)).map((a) => a.date))).toBeLessThanOrEqual(2);
    }
    // A mano oltre il tetto: avviso.
    const three: Assignment[] = ['2026-11-07', '2026-11-15', '2026-11-21'].map((date) => ({ date, slot: 'OBI_M', idx: 0, who: 'alfa', source: 'manual' }));
    const ws = validate(input, three).filter((w) => w.message.startsWith('Più di 2 weekend'));
    expect(ws.map((w) => [w.date, w.level])).toEqual([['2026-11-21', 'warn']]);
  });

  it('nessuno resta senza weekend nel mese', () => {
    for (const e of input.enrollments) {
      const days = res.assignments.filter((a) => a.who === e.personId && isWeekend(a.date)).map((a) => a.date);
      expect([e.personId, countWeekends(days)]).not.toEqual([e.personId, 0]);
    }
  });

  it('il weekend va prima a chi nel mese non ne ha ancora fatto uno, anche se è disponibile un solo giorno', () => {
    const third = input.enrollments.filter((e) => e.year === 3).map((e) => e.personId);
    const weekendDays = daysOfMonth('2026-11').filter(isWeekend);
    // Due III anno disponibili solo domenica 29.
    const absences = third.slice(0, 2).flatMap((personId) =>
      weekendDays.filter((d) => d !== '2026-11-29').map((date) => ({ personId, date, kind: 'X' as const })),
    );
    const r = suggestMonth(exampleInput({ absences }));
    for (const p of third.slice(0, 2)) expect(r.assignments.some((a) => a.who === p && a.date === '2026-11-29')).toBe(true);
  });

  it('bilancia i giorni di weekend lavorati dentro ogni anno di corso', () => {
    for (const year of [5, 4, 3]) {
      const ids = input.enrollments.filter((e) => e.year === year).map((e) => e.personId);
      const days = ids.map((id) => new Set(res.assignments.filter((a) => a.who === id && isWeekend(a.date)).map((a) => a.date)).size);
      expect(Math.max(...days) - Math.min(...days)).toBeLessThanOrEqual(2);
    }
  });

  it('i blocchi Ped Urg del mese vanno a persone diverse e pesano sui Ped Urg feriali', () => {
    const starts = res.assignments.filter((a) => a.slot === 'PEDU_P' && weekday(a.date) === 5).map((a) => a.who);
    expect(starts.length).toBe(4); // novembre 2026: venerdì 6, 13, 20, 27
    expect(new Set(starts).size).toBe(4);
    const ids = input.enrollments.filter((e) => e.year === 4).map((e) => e.personId);
    const pedu = ids.map((id) => res.assignments.filter((a) => a.who === id && a.slot.startsWith('PEDU')).length);
    expect(Math.max(...pedu) - Math.min(...pedu)).toBeLessThanOrEqual(2);
  });

  it('con lo storico i blocchi Ped Urg vanno prima a chi non ne ha fatti', () => {
    const ids = input.enrollments.filter((e) => e.year === 4).map((e) => e.personId);
    const done = ids.slice(0, 4);
    const extraHistory = Object.fromEntries(done.map((id) => [id, { weekend: 0, blocks: 1 }]));
    const r = suggestMonth({ ...input, extraHistory });
    const starts = r.assignments.filter((a) => a.slot === 'PEDU_P' && weekday(a.date) === 5).map((a) => a.who);
    expect(starts.some((id) => done.includes(id))).toBe(false);
  });

  it('countExtras conta giorni di weekend e blocchi Ped Urg', () => {
    const x = countExtras([
      { date: '2026-11-06', slot: 'PEDU_P', idx: 0, who: 'kilo', source: 'suggested' },
      { date: '2026-11-07', slot: 'PEDU_M', idx: 0, who: 'kilo', source: 'suggested' },
      { date: '2026-11-07', slot: 'PEDU_P', idx: 0, who: 'kilo', source: 'suggested' },
      { date: '2026-11-08', slot: 'PS_NOTTE', idx: 0, who: 'alfa', source: 'suggested' },
      { date: '2026-11-09', slot: 'PS_NOTTE', idx: 0, who: RUOTA, source: 'suggested' },
    ]);
    expect(x.kilo).toEqual({ weekend: 1, blocks: 1, obiWeekends: 0 });
    expect(x.alfa).toEqual({ weekend: 1, blocks: 0, obiWeekends: 0 });
    expect(x[RUOTA]).toBeUndefined();
  });

  it('reparti facoltativi: lun–ven, V o IV anno, solo a mano, tutto il giorno', () => {
    const wards = (d: string) => buildDemand(d, { vPresent: true }).filter((p) => OPTIONAL_WARDS.includes(p.slot));
    expect(wards('2026-11-02').map((p) => [p.slot, p.years, p.manualOnly])).toEqual(OPTIONAL_WARDS.map((s) => [s, [5, 4], true]));
    expect(wards('2026-11-07')).toEqual([]); // sab
    expect(res.assignments.some((a) => OPTIONAL_WARDS.includes(a.slot))).toBe(false);
    // Chi è in reparto quel giorno non riceve altri turni; fuori dal bilanciamento.
    const extra: Assignment = { date: '2026-11-03', slot: 'ORTO', idx: 0, who: 'kilo', source: 'manual' };
    const r = suggestMonth(exampleInput({ locked: [extra] }));
    expect(r.assignments.some((a) => a.date === '2026-11-03' && a.who === 'kilo')).toBe(false);
    // Tutto il giorno: "no P" basta per l'avviso.
    const ws = validate(exampleInput({ absences: [{ personId: 'kilo', date: '2026-11-03', kind: 'noP' }] }), [extra]);
    expect(ws.some((w) => w.personId === 'kilo' && w.message.startsWith('Non disponibile'))).toBe(true);
  });

  it('notte, secondo posto: ruota comune (lun/mer/ven) o IV anno (mar/gio), che conta nel bilanciamento', () => {
    const second = (d: string) => buildDemand(d, { vPresent: true }).find((p) => p.slot === 'PS_NOTTE' && p.idx === 1);
    expect(second('2026-11-02')).toMatchObject({ manualOnly: false, ruotaFallback: true, years: [] }); // lun
    expect(second('2026-11-03')).toMatchObject({ manualOnly: false, ruotaFallback: true, years: [4] }); // mar
    expect(second('2026-11-07')).toMatchObject({ manualOnly: false, ruotaFallback: false, years: [4] }); // sab, 1° weekend
    for (const a of res.assignments.filter((x) => x.slot === 'PS_NOTTE' && x.idx === 1 && [2, 4].includes(weekday(x.date)))) expect(yearOf(a.who)).toBe(4);
    // Uno specializzando inserito a mano al posto della ruota: smonto il giorno dopo e la notte conta nello storico.
    const extra: Assignment = { date: '2026-11-02', slot: 'PS_NOTTE', idx: 1, who: 'kilo', source: 'manual' };
    const r = suggestMonth(exampleInput({ locked: [extra] }));
    expect(r.assignments.some((a) => a.who === 'kilo' && (a.date === '2026-11-02' || a.date === '2026-11-03'))).toBe(false);
    expect(countAssignments([extra]).kilo.PS_NOTTE).toBe(1);
    // Stessa persona nei due posti della stessa notte: avviso (con poche persone può capitare).
    const ws = validate(input, [
      { date: '2026-11-03', slot: 'PS_NOTTE', idx: 0, who: 'alfa', source: 'manual' },
      { date: '2026-11-03', slot: 'PS_NOTTE', idx: 1, who: 'alfa', source: 'manual' },
    ]);
    expect(ws.find((w) => w.message.startsWith('Due turni nella stessa fascia (notte)'))?.level).toBe('error');
  });

  it('PS turno lungo (12–18): lun–ven (non nei festivi), solo a mano, V o IV anno; occupa mattina e pomeriggio e conta nel totale', () => {
    for (const date of daysOfMonth('2026-12')) {
      const p = buildDemand(date, { vPresent: true }).find((x) => x.slot === 'PS_LUNGO');
      if (isWeekend(date) || isFestivoFeriale(date)) expect(p).toBeUndefined();
      else expect([p?.manualOnly, p?.years]).toEqual([true, [5, 4]]);
    }
    const iii = input.enrollments.find((e) => e.year === 3)!.personId;
    const w3 = validate(input, [{ date: '2026-11-10', slot: 'PS_LUNGO', idx: 0, who: iii, source: 'manual' }]);
    expect(w3.find((w) => w.personId === iii)?.level).toBe('warn');
    expect(res.assignments.some((a) => a.slot === 'PS_LUNGO')).toBe(false);
    const v = input.enrollments.find((e) => e.year === 5)!.personId;
    const lungo: Assignment = { date: '2026-11-10', slot: 'PS_LUNGO', idx: 0, who: v, source: 'manual' };
    // "no P": non disponibile per il turno lungo.
    const noP = validate({ ...input, absences: [{ personId: v, date: '2026-11-10', kind: 'noP' }] }, [lungo]);
    expect(noP.some((w) => w.personId === v && w.level === 'error' && w.message.startsWith('Non disponibile'))).toBe(true);
    // Con un turno di mattina lo stesso giorno: errore (stessa fascia).
    const clash = validate(input, [lungo, { date: '2026-11-10', slot: 'PS_ALTI_M', idx: 0, who: v, source: 'manual' }]);
    expect(clash.some((w) => w.personId === v && w.level === 'error' && w.message.startsWith('Due turni nella stessa fascia'))).toBe(true);
    // Il motore lo rispetta: quel giorno non gli dà altri turni.
    const r = suggestMonth({ ...input, locked: [lungo] });
    expect(r.assignments.filter((a) => a.who === v && a.date === '2026-11-10')).toEqual([]);
    expect(countAssignments([lungo])[v].PS_LUNGO).toBe(1);
  });

  it('casella "Turno lungo" della scheda Persone: senza spunta avviso a mano, ma il bilanciamento non cambia', () => {
    expect([YEAR_COVER_GROUPS[5].LUNGO, YEAR_COVER_GROUPS[4].LUNGO, YEAR_COVER_GROUPS[3].LUNGO]).toEqual(['manual', 'manual', undefined]);
    expect(YEAR_COVER_GROUPS[5].PS).toBe('yes');
    const v = input.enrollments.find((e) => e.year === 5)!.personId;
    const enrollments = input.enrollments.map((e) => (e.personId === v ? { ...e, covers: ALL_COVERS.filter((g) => g !== 'LUNGO') } : e));
    const inp = { ...input, enrollments };
    const roster = makeRoster(inp);
    expect(roster.restricted(v, '2026-11-10')).toBe(false);
    expect(roster.excludedFrom(v, '2026-11-10', ['PS_LUNGO'])).toBe('non copre Turno lungo');
    expect(roster.excludedFrom(v, '2026-11-10', ['PS_ALTI_M'])).toBeNull();
    const ws = validate(inp, [{ date: '2026-11-10', slot: 'PS_LUNGO', idx: 0, who: v, source: 'manual' }]);
    expect(ws.some((w) => w.personId === v && w.message.includes('non copre Turno lungo'))).toBe(true);
  });

  it('segnala assenze e doppi turni nelle modifiche manuali', () => {
    const inp = exampleInput({ absences: [{ personId: 'alfa', date: '2026-11-04', kind: 'X' }] });
    const ws = validate(inp, [
      { date: '2026-11-04', slot: 'OBI_P', idx: 0, who: 'alfa', source: 'manual' },
      { date: '2026-11-04', slot: 'PS_ALTI_M', idx: 0, who: 'bravo', source: 'manual' },
      { date: '2026-11-04', slot: 'OBI_M', idx: 0, who: 'bravo', source: 'manual' },
      { date: '2026-11-04', slot: 'OBI_M', idx: 0, who: 'sierra', source: 'manual' },
    ]);
    const msgs = ws.filter((w) => w.level === 'error').map((w) => w.message);
    expect(msgs).toContain('Non disponibile: in Disponibilità ha segnato "X" (indisponibile)');
    // PS alti M e OBI M alla stessa persona: stessa fascia, errore.
    expect(ws.find((w) => w.personId === 'bravo' && w.slot === 'OBI_M')?.message).toBe('Due turni nella stessa fascia (mattina): OBI M e PS alti M');
    // Una riga sola nell'elenco: stesso gruppo per le due celle.
    expect(new Set(ws.filter((w) => w.personId === 'bravo' && w.message.startsWith('Due turni')).map((w) => w.group)).size).toBe(1);
    expect(ws.find((w) => w.personId === 'bravo' && w.message.startsWith('Due turni'))?.level).toBe('error');
    // III anno in OBI scelto a mano (sostituzione): avviso, non errore.
    const iii = ws.find((w) => w.personId === 'sierra' && w.message.includes('III anno di norma non copre'));
    expect(iii?.level).toBe('warn');
  });

  it('più turni nello stesso giorno: stessa fascia errore, mattina e pomeriggio avviso leggero, notte e giorno avviso', () => {
    const ws = validate(exampleInput(), [
      // mercoledì: IV anno ai verdi la mattina e agli alti il pomeriggio
      { date: '2026-11-04', slot: 'PS_VERDI_M', idx: 0, who: 'kilo', source: 'manual' },
      { date: '2026-11-04', slot: 'PS_ALTI_P', idx: 1, who: 'kilo', source: 'manual' },
      { date: '2026-11-04', slot: 'PEDU_M', idx: 0, who: 'lima', source: 'suggested' },
      { date: '2026-11-04', slot: 'PS_NOTTE', idx: 0, who: 'lima', source: 'manual' },
      // reparto tutto il giorno e PS pomeriggio: stessa fascia
      { date: '2026-11-05', slot: 'ORTO', idx: 0, who: 'alfa', source: 'manual' },
      { date: '2026-11-05', slot: 'PS_AUTO_P', idx: 0, who: 'alfa', source: 'manual' },
    ]);
    const of = (p: string) => ws.filter((w) => w.personId === p && !w.message.includes('di norma') && !w.message.startsWith('Smonto'));
    expect(of('kilo').map((w) => [w.level, w.message])).toEqual([
      ['info', 'Mattina e pomeriggio nello stesso giorno'],
      ['info', 'Mattina e pomeriggio nello stesso giorno'],
    ]);
    expect(of('lima').every((w) => w.level === 'warn' && w.message === 'Notte e turno di giorno nello stesso giorno')).toBe(true);
    expect(of('alfa').filter((w) => w.message.startsWith('Due turni nella stessa fascia (pomeriggio)')).length).toBe(2);
    // Il 12h del weekend non si segnala.
    const we = validate(exampleInput(), [
      { date: '2026-11-07', slot: 'PEDU_M', idx: 0, who: 'kilo', source: 'manual' },
      { date: '2026-11-07', slot: 'PEDU_P', idx: 0, who: 'kilo', source: 'manual' },
    ]);
    expect(we.filter((w) => w.personId === 'kilo')).toEqual([]);
    // 12h diviso a mano tra due persone: avviso, una riga sola.
    const split = validate(exampleInput(), [
      { date: '2026-11-07', slot: 'PEDU_M', idx: 0, who: 'kilo', source: 'manual' },
      { date: '2026-11-07', slot: 'PEDU_P', idx: 0, who: 'lima', source: 'suggested' },
    ]).filter((w) => w.message === 'Turno da 12h diviso tra due persone');
    expect(split.map((w) => w.level)).toEqual(['warn', 'warn']);
    expect(split[0].group).toBe(split[1].group);
  });

  it('i nomi esterni scritti a mano si mostrano ma non si contano', () => {
    const ext: Assignment = { date: '2026-11-04', slot: 'PS_ALTI_M', idx: 0, who: `${EXTERNAL}Rossi`, source: 'manual' };
    expect(countAssignments([ext])).toEqual({});
    expect(countExtras([ext])).toEqual({});
    expect(validate(exampleInput(), [ext]).filter((w) => w.personId === ext.who)).toEqual([]);
    const r = suggestMonth(exampleInput({ locked: [ext] }));
    expect(r.assignments.some((a) => keyOf(a) === keyOf(ext))).toBe(false);
  });
});

describe('festivi', () => {
  it('lista ufficiale italiana con Pasqua mobile, 4 ottobre e 31 dicembre; niente 24 dicembre', () => {
    expect(easter(2027)).toBe('2027-03-28');
    expect(easter(2026)).toBe('2026-04-05');
    expect(festiviBetween('2026-11-01', '2027-10-31').map((f) => f.date)).toEqual([
      '2026-11-01', '2026-12-08', '2026-12-25', '2026-12-26', '2026-12-31', '2027-01-01', '2027-01-06',
      '2027-03-28', '2027-03-29', '2027-04-25', '2027-05-01', '2027-06-02', '2027-08-15', '2027-10-04',
    ]);
    expect(festivoName('2026-12-24')).toBeNull();
    expect(isFestivoFeriale('2026-11-01')).toBe(false); // domenica: già weekend
    expect(isFestivoFeriale('2026-12-08')).toBe(true);
  });

  it('festivo infrasettimanale: schema del sabato (12h), notte del giorno della settimana', () => {
    const day = buildDemand('2026-12-08', { vPresent: true }); // martedì
    const slots = day.filter((p) => !p.manualOnly).map((p) => `${p.slot}#${p.idx}:${p.years.join('')}:${p.alsoSlots.join('')}`);
    expect(slots.sort()).toEqual(
      [
        'PS_ALTI_M#0:5:PS_ALTI_P', 'PS_ALTI_M#1:3:PS_ALTI_P', 'PS_VERDI_M#0:3:PS_VERDI_P',
        'PS_NOTTE#0:5:', 'PS_NOTTE#1:4:', 'OBI_M#0:5:OBI_P', 'PEDU_M#0:4:PEDU_P',
      ].sort(),
    );
    expect(day.some((p) => p.slot === 'AMB' || OPTIONAL_WARDS.includes(p.slot))).toBe(false);
    expect(day.every((p) => !p.prevDaySlot && !p.planBlock && !p.blockAhead?.length)).toBe(true);
  });

  it('venerdì festivo: il blocco Ped Urg parte dal sabato; lunedì festivo: il blocco finisce la domenica', () => {
    const fri = buildDemand('2026-12-25', { vPresent: true });
    expect(fri.find((p) => p.slot === 'PEDU_M')!.planBlock).toBeFalsy();
    const sat = buildDemand('2026-12-26', { vPresent: true }).find((p) => p.slot === 'PEDU_M')!;
    expect([sat.planBlock, sat.prevDaySlot, sat.blockAhead]).toEqual([true, undefined, [['PEDU_M', 'PEDU_P'], ['PEDU_M']]]);
    const friBeforePasquetta = buildDemand('2027-03-26', { vPresent: true }).find((p) => p.slot === 'PEDU_P')!;
    expect(friBeforePasquetta.blockAhead).toEqual([['PEDU_M', 'PEDU_P'], ['PEDU_M', 'PEDU_P']]);
  });

  const dec = exampleInput({ month: '2026-12', params: { month: '2026-12', exams: [] } });
  const res = suggestMonth(dec);
  const days = (who: string) => new Set(res.assignments.filter((a) => a.who === who).map((a) => a.date));

  it('gennaio 2027: nessun posto scoperto, mar/gio due IV anno, venerdì del IV al IV', () => {
    const jan = exampleInput({ month: '2027-01', params: { month: '2027-01', exams: [] } });
    const r = suggestMonth(jan);
    expect(r.holes).toEqual([]);
    // Con 8 IV anno il secondo posto di mar/gio va sempre a un IV anno.
    const second = r.assignments.filter((a) => a.slot === 'PS_NOTTE' && a.idx === 1 && [2, 4].includes(weekday(a.date)));
    expect(second.length).toBe(8);
    expect(second.every((a) => yearOf(a.who) === 4)).toBe(true);
    for (const a of r.assignments.filter((x) => x.slot === 'PS_NOTTE' && x.idx === 0 && nightPlan(x.date)[0] === 4)) {
      expect(yearOf(a.who)).toBe(4);
    }
    expect(validate(jan, r.assignments).filter((w) => w.level === 'error')).toEqual([]);
  });

  it('gennaio 2027 con pochi IV anno: il secondo IV di mar/gio cede alla ruota comune, non toglie Ped Urg né raddoppia le notti', () => {
    const base = exampleInput({ month: '2027-01', params: { month: '2027-01', exams: [] } });
    const drop = base.enrollments.filter((e) => e.year === 4).slice(6).map((e) => e.personId);
    const jan = { ...base, enrollments: base.enrollments.filter((e) => !drop.includes(e.personId)), people: base.people.filter((p) => !drop.includes(p.id)) };
    const r = suggestMonth(jan);
    expect(r.holes).toEqual([]);
    const second = r.assignments.filter((a) => a.slot === 'PS_NOTTE' && a.idx === 1 && [2, 4].includes(weekday(a.date)));
    expect(second.some((a) => a.who === RUOTA)).toBe(true);
    for (const a of second.filter((x) => x.who !== RUOTA)) {
      expect(yearOf(a.who)).toBe(4);
      const nights = r.assignments.filter((x) => x.who === a.who && x.slot === 'PS_NOTTE' && weekStart(x.date) === weekStart(a.date));
      expect(nights.length).toBe(1);
    }
  });

  it('chi fa 12h nel festivo smonta il giorno dopo', () => {
    for (const f of ['2026-12-08', '2026-12-25', '2026-12-31']) {
      const people = new Set(res.assignments.filter((a) => a.date === f && a.slot !== 'PS_NOTTE' && isPerson(a.who)).map((a) => a.who));
      for (const p of people) expect(days(p).has(addDays(f, 1)), `${p} ${f}`).toBe(false);
    }
  });

  it('festivo attaccato al weekend: di giorno persone diverse', () => {
    const dayWorkers = (d: string) =>
      new Set(res.assignments.filter((a) => a.date === d && a.slot !== 'PS_NOTTE' && isPerson(a.who)).map((a) => a.who));
    const fest = dayWorkers('2026-12-25');
    for (const d of ['2026-12-26', '2026-12-27']) for (const p of dayWorkers(d)) expect(fest.has(p), `${p} ${d}`).toBe(false);
    expect(validate(dec, res.assignments).filter((w) => /festivo/.test(w.message))).toEqual([]);
  });

  it('countExtras conta i festivi infrasettimanali lavorati, non quelli di weekend', () => {
    const x = countExtras([
      { date: '2026-12-08', slot: 'OBI_M', idx: 0, who: 'alfa', source: 'manual' },
      { date: '2026-12-08', slot: 'OBI_P', idx: 0, who: 'alfa', source: 'manual' },
      { date: '2026-12-26', slot: 'OBI_M', idx: 0, who: 'alfa', source: 'manual' },
    ]);
    expect(x.alfa.festivi).toBe(1);
    expect(x.alfa.weekend).toBe(1);
  });

  it('segnala lo smonto dopo il festivo e il festivo attaccato al weekend', () => {
    const a = (date: string, slot: Assignment['slot']): Assignment => ({ date, slot, idx: 0, who: 'alfa', source: 'manual' });
    const w = validate(dec, [a('2026-12-25', 'OBI_M'), a('2026-12-25', 'OBI_P'), a('2026-12-27', 'PS_ALTI_M'), a('2026-12-08', 'OBI_M'), a('2026-12-08', 'OBI_P'), a('2026-12-09', 'PS_ALTI_M')]);
    const msgs = w.filter((x) => x.personId === 'alfa').map((x) => `${x.date} ${x.message}`);
    expect(msgs).toContain('2026-12-09 Smonto dopo il festivo non rispettato');
    expect(msgs).toContain('2026-12-27 Lavora anche nel festivo attaccato al weekend');
    expect(msgs).toContain('2026-12-25 Lavora anche nel weekend attaccato al festivo');
  });
});

describe('bilanciamento in proporzione ai giorni di presenza', () => {
  const generate = (months: string[], windows: Record<string, { from: string; to?: string }[]>, absences: { personId: string; date: string; kind: 'F' }[] = []) => {
    const enrollments = exampleInput().enrollments.flatMap((e) =>
      windows[e.personId] ? windows[e.personId].map((w) => ({ ...e, activeFrom: w.from, activeTo: w.to })) : [e],
    );
    const byMonth: Record<string, Assignment[]> = {};
    let holes = 0;
    for (const month of months) {
      const past = Object.values(byMonth).flat();
      const input = exampleInput({ month, params: { month, exams: [] }, enrollments, absences, runs: 40 });
      const r = suggestMonth({
        ...input,
        history: countAssignments(past),
        extraHistory: countExtras(past),
        credit: presenceCredit(makeRoster(input), input.people, enrollments, input.academicYear, byMonth),
        previous: past.filter((a) => a.date >= addDays(`${month}-01`, -3)),
      });
      holes += r.holes.length;
      byMonth[month] = r.assignments;
    }
    const total = (id: string, month: string, from = 1, to = 31) =>
      byMonth[month].filter((a) => a.who === id && Number(a.date.slice(8)) >= from && Number(a.date.slice(8)) <= to).length;
    const mean = (year: number, month: string, from = 1, to = 31) => {
      const ids = [...YEARS].filter(([id, y]) => y === year && !windows[id]).map(([id]) => id);
      return ids.reduce((s, id) => s + total(id, month, from, to), 0) / ids.length;
    };
    return { total, mean, holes };
  };

  it('chi entra a gennaio fa turni come gli altri, senza recuperare novembre e dicembre', () => {
    const g = generate(['2026-11', '2026-12', '2027-01', '2027-02'], { alfa: [{ from: '2027-01-01' }], kilo: [{ from: '2027-01-01' }] });
    for (const [id, year] of [['alfa', 5], ['kilo', 4]] as const) {
      for (const m of ['2027-01', '2027-02']) {
        expect(Math.abs(g.total(id, m) - g.mean(year, m))).toBeLessThanOrEqual(4);
      }
    }
    expect(g.holes).toBe(0);
  }, 60000);

  it('chi esce a metà novembre e rientra a metà dicembre fa circa metà turni in quei mesi', () => {
    const g = generate(['2026-11', '2026-12', '2027-01'], { alfa: [{ from: '2026-11-01', to: '2026-11-15' }, { from: '2026-12-16' }] });
    for (const m of ['2026-11', '2026-12', '2027-01']) {
      const expected = g.mean(5, m) * (m === '2027-01' ? 1 : 0.5);
      expect(Math.abs(g.total('alfa', m) - expected)).toBeLessThanOrEqual(4);
    }
  }, 60000);

  it('ferie e indisponibilità non danno accrediti', () => {
    const input = exampleInput({ absences: daysOfMonth('2026-11').map((date) => ({ personId: 'alfa', date, kind: 'F' as const })) });
    const { assignments } = suggestMonth({ ...input, runs: 2 });
    expect(presenceCredit(makeRoster(input), input.people, input.enrollments, input.academicYear, { '2026-11': assignments })).toEqual({});
  });
});
