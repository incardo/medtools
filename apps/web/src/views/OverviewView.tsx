import { Fragment, useMemo, useState } from 'react';
import { MAX_WEEKENDS, daysOfMonth, demandForMonth, makeRoster, monthsOfAcademicYear, type Enrollment, type Person, type Year } from '@medtools/engine';
import { YEAR_LABEL, academicYearFor, engineInput } from '../store';
import { monthLabel, shortDate, type ViewProps } from '../format';
import { groupEnds, headerRows } from '../calendarHeaders';
import { SUMMARY_COLS, SUMMARY_HEADERS, SUMMARY_TURNS, slotsByYear, summarize, summaryValue, turnSlots, WARD_KEYS, type SummaryCol } from '../summary';

const HEAD_ROWS = headerRows(SUMMARY_HEADERS);
const ENDS = groupEnds(HEAD_ROWS);
/** Colonne confrontate con la media del proprio anno di corso (le assenze no). */
// Il turno lungo è facoltativo: si conta ma non si confronta con la media.
const BALANCED: SummaryCol[] = [...SUMMARY_TURNS.map((t) => t.key).filter((k) => !WARD_KEYS.includes(k) && k !== 'PS_LUNGO'), 'total', 'scaled', 'weekend', 'festivi'];

type Mode = 'mese' | 'anno';

/** Sfondo in base allo scarto dalla media del gruppo: blu sotto, arancione sopra, più intenso quanto più lontano. */
function heat(v: number, mean: number, maxDev: number): string | undefined {
  const d = v - mean;
  if (Math.abs(d) < 1) return undefined;
  const a = 0.12 + (0.45 * Math.abs(d)) / Math.max(maxDev, 1);
  return d < 0 ? `rgba(46, 144, 250, ${a.toFixed(2)})` : `rgba(247, 144, 9, ${a.toFixed(2)})`;
}

/** Colonne delle assenze: solo rosso, più scuro quanti più giorni (scala unica per le tre colonne). */
const ABSENCE_COLS: SummaryCol[] = ['ferie', 'indisp', 'parziali'];

function absenceBg(col: SummaryCol, v: number, max: number): string | undefined {
  if (!ABSENCE_COLS.includes(col) || !v) return undefined;
  return `rgba(215, 38, 61, ${(0.12 + (0.6 * v) / Math.max(max, 1)).toFixed(2)})`;
}

export function OverviewView({ data, month }: ViewProps) {
  const [mode, setMode] = useState<Mode>('mese');
  const ay = academicYearFor(data, month);
  const days = daysOfMonth(month);
  const input = useMemo(() => engineInput(data, month), [data, month]);
  const roster = useMemo(() => makeRoster(input), [input]);
  const expected = useMemo(() => slotsByYear(demandForMonth(input, roster)), [input, roster]);
  const months = useMemo(
    () => (mode === 'mese' ? [month] : monthsOfAcademicYear(ay.id).filter((m) => m <= month)),
    [mode, month, ay.id],
  );
  const sums = useMemo(() => summarize(data, months), [data, months]);

  const groups = useMemo(() => {
    const byYear = new Map<Year, Person[]>();
    for (const p of data.people) {
      const first = days.find((d) => roster.yearOf(p.id, d));
      if (!first) continue;
      const y = roster.yearOf(p.id, first)!;
      byYear.set(y, [...(byYear.get(y) ?? []), p]);
    }
    return ([5, 4, 3] as Year[])
      .filter((y) => byYear.has(y))
      .map((year) => {
        const people = byYear.get(year)!.sort((a, b) => a.name.localeCompare(b.name));
        const pertinent = (p: Person, col: SummaryCol) =>
          col === 'BAMBI'
            ? p.bambiInterest
            : col === 'PS_LUNGO'
              ? true
            : WARD_KEYS.includes(col)
              ? year !== 3
              : (turnSlots(col)?.some((s) => expected[year].has(s)) ?? true);
        // Media e scarto massimo per colonna, solo tra chi quel turno lo fa per regola.
        const stats = new Map<SummaryCol, { mean: number; maxDev: number }>();
        for (const col of BALANCED) {
          const who = people.filter((p) => pertinent(p, col));
          const vs = who.map((p) => summaryValue(sums[p.id], col));
          if (!vs.length) continue;
          let mean = vs.reduce((s, v) => s + v, 0) / vs.length;
          if (col === 'scaled') {
            // Media pesata sui giorni di presenza: chi c'è stato pochi giorni non la sposta.
            const sum = (f: 'total' | 'activeDays' | 'refDays') => who.reduce((s, p) => s + (sums[p.id]?.[f] ?? 0), 0);
            const active = sum('activeDays');
            mean = active ? (sum('total') / active) * (sum('refDays') / who.length) : 0;
          }
          stats.set(col, { mean, maxDev: Math.max(...vs.map((v) => Math.abs(v - mean))) });
        }
        return { year, people, pertinent, stats };
      });
  }, [data.people, days, roster, expected, sums]);

  // Valore massimo tra tutte le colonne delle assenze e tutte le persone mostrate: dà la scala del rosso.
  const absMax = useMemo(() => {
    const ids = groups.flatMap((g) => g.people.map((p) => p.id));
    return Math.max(0, ...ABSENCE_COLS.flatMap((col) => ids.map((id) => summaryValue(sums[id], col))));
  }, [groups, sums]);

  // Periodi di attività nell'anno di specializzazione (più di uno se la persona esce e rientra).
  const periods = useMemo(() => {
    const m = new Map<string, Enrollment[]>();
    for (const e of data.enrollments) if (e.academicYear === ay.id) m.set(e.personId, [...(m.get(e.personId) ?? []), e]);
    for (const list of m.values()) list.sort((a, b) => a.activeFrom.localeCompare(b.activeFrom));
    return m;
  }, [data.enrollments, ay.id]);

  const presence = (p: Person) => {
    const s = sums[p.id];
    return s ? `${s.total} turni in ${s.activeDays} giorni di presenza su ${s.refDays}. ` : '';
  };

  const cls = (col: number, extra = '') =>`num${ENDS.has(col) ? ' gend' : ''}${extra}`;

  return (
    <section>
      <div className="toolbar">
        <h2>Panoramica · {monthLabel(month)}</h2>
        <div className="seg" role="group" aria-label="Periodo">
          <button className={mode === 'mese' ? 'active' : ''} onClick={() => setMode('mese')}>
            Mese
          </button>
          <button className={mode === 'anno' ? 'active' : ''} onClick={() => setMode('anno')}>
            Anno {ay.id} fino a {monthLabel(month).split(' ')[0]}
          </button>
        </div>
      </div>
      <p className="hint">
        Turni per tipo; mattina e pomeriggio si contano insieme (in PS restano separati alti, verdi e notte). Un turno da 12h conta come due. <b>Sab/dom · Giorni</b> = giorni di sabato o
        domenica lavorati (un 12h conta una volta), non il numero di weekend. <b>Sab/dom · Weekend</b> = weekend distinti con almeno un
        turno (anche una sola giornata conta): per il V anno il tetto è {MAX_WEEKENDS[5]} al mese. <b>Festivi (lun–ven)</b> = giorni festivi infrasettimanali lavorati (un
        12h conta una volta); i festivi che cadono di sabato o domenica sono già in Sab/dom e non si contano qui. Il totale esclude Bambi e i reparti facoltativi (fuori dal bilanciamento). La ruota comune non è conteggiata. Lo storico dell'anno si azzera a novembre.
      </p>
      <p className="hint">
        <b>Totale · Proporz.</b> = quanti turni avrebbe fatto la persona se fosse stata presente per tutto il periodo, allo stesso ritmo:
        turni × giorni del periodo ÷ giorni di presenza (es. 10 turni in 15 giorni su 30 = 20). Serve a confrontare chi c'è sempre con chi
        va via e poi rientra; per chi c'è sempre è uguale a Turni. Contano solo le date Dal/Al, <b>non ferie e indisponibilità</b>. Con pochi
        giorni nella colonna <b>Presenza</b> è solo indicativo: es. 5 turni in 6 giorni su 31 danno 25,8. Anche il motore bilancia in proporzione ai giorni di presenza.
      </p>
      <div className="legend">
        <span className="chip" style={{ background: 'rgba(46, 144, 250, 0.35)' }}>
          sotto la media del proprio anno
        </span>
        <span className="chip" style={{ background: 'rgba(247, 144, 9, 0.35)' }}>
          sopra la media del proprio anno
        </span>
        <span className="chip na">turno non previsto per quell'anno</span>
      </div>
      <div className="table-wrap">
        <table className="overview cal">
          <thead>
            {HEAD_ROWS.map((row, r) => (
              <tr key={r}>
                {r === 0 && (
                  <>
                    <th rowSpan={HEAD_ROWS.length} className="sticky">
                      Persona
                    </th>
                    <th rowSpan={HEAD_ROWS.length} title="Data di ingresso nell'anno di specializzazione">
                      Dal
                    </th>
                    <th rowSpan={HEAD_ROWS.length} title="Ultimo giorno di attività (vuoto = fino a fine anno)">
                      Al
                    </th>
                    <th
                      rowSpan={HEAD_ROWS.length}
                      className="gend"
                      title="Giorni di presenza nel periodo mostrato, secondo le date Dal/Al (ferie e indisponibilità non li riducono)"
                    >
                      Presenza (giorni)
                    </th>
                  </>
                )}
                {row.map((h) => (
                  <th
                    key={h.col}
                    colSpan={h.colSpan}
                    rowSpan={h.rowSpan}
                    title={h.label === 'Proporz.' ? 'Turni riportati al periodo intero, in base ai giorni di presenza (date Dal/Al)' : undefined}
                    className={(r < 2 ? 'group' : '') + (ENDS.has(h.col + h.colSpan - 1) ? ' gend' : '')}
                  >
                    {h.label}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {groups.map(({ year, people, pertinent, stats }) => (
              <Fragment key={year}>
                <tr className="group-row">
                  <th className="sticky name">
                    <span className={`chip y${year}`}>{YEAR_LABEL[year]} anno</span>{' '}
                    <span className="muted">
                      {people.length} {people.length === 1 ? 'persona' : 'persone'} · media
                    </span>
                  </th>
                  <td />
                  <td />
                  <td className="gend" />
                  {SUMMARY_COLS.map((col, i) => {
                    const s = stats.get(col);
                    return (
                      <td key={col} className={cls(i, ' muted')}>
                        {s ? s.mean.toFixed(1).replace('.', ',') : ''}
                      </td>
                    );
                  })}
                </tr>
                {people.map((p) => (
                  <tr key={p.id}>
                    <th className="sticky name">{p.name}</th>
                    <td className="period muted">
                      {(periods.get(p.id) ?? []).map((e) => (
                        <div key={e.activeFrom}>{shortDate(e.activeFrom)}</div>
                      ))}
                    </td>
                    <td className="period muted">
                      {(periods.get(p.id) ?? []).map((e) => (
                        <div key={e.activeFrom}>{e.activeTo ? shortDate(e.activeTo) : '–'}</div>
                      ))}
                    </td>
                    <td className="period gend">
                      {sums[p.id]?.activeDays < sums[p.id]?.refDays ? <b>{sums[p.id].activeDays}</b> : sums[p.id]?.activeDays}
                      <span className="muted"> / {sums[p.id]?.refDays}</span>
                    </td>
                    {SUMMARY_COLS.map((col, i) => {
                      const v = summaryValue(sums[p.id], col);
                      const s = stats.get(col);
                      if (!pertinent(p, col) && !v)
                        return (
                          <td key={col} className={cls(i, ' na')} title="Non previsto per questo anno di corso" />
                        );
                      const bg = s && pertinent(p, col) ? heat(v, s.mean, s.maxDev) : absenceBg(col, v, absMax);
                      return (
                        <td
                          key={col}
                          className={cls(i, col === 'total' ? ' strong' : '')}
                          style={bg ? { background: bg } : undefined}
                          title={s ? `${col === 'scaled' ? presence(p) : ''}Media ${YEAR_LABEL[year]} anno: ${s.mean.toFixed(1).replace('.', ',')}` : undefined}
                        >
                          {String(v).replace('.', ',')}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
