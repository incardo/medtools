import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { COLUMNS, daysOfMonth, type Position, type Roster, type Year } from '@medtools/engine';
import { YEAR_LABEL, type AppData, type Cell } from '../store';
import { dayLabel, monthLabel } from '../format';
import { applyImport, columnLabel, diff, norm, type Choice, type ParsedSheet } from '../importExcel';

const enc = (c: Choice) => (c.kind === 'person' ? `p:${c.id}` : c.kind);
const dec = (v: string): Choice => (v.startsWith('p:') ? { kind: 'person', id: v.slice(2) } : v === 'ruota' ? { kind: 'ruota' } : { kind: 'ext' });

/** Anteprima dell'import da Excel: cosa cambia, come leggere i nomi, poi applica (ed eventualmente blocca il mese). */
export function ImportDialog({
  file,
  parsed,
  data,
  setData,
  month,
  cells,
  roster,
  demand,
  locked,
  onClose,
}: {
  file: string;
  parsed: ParsedSheet;
  data: AppData;
  setData: Dispatch<SetStateAction<AppData>>;
  month: string;
  cells: Record<string, Cell>;
  roster: Roster;
  demand: Position[][];
  locked: boolean;
  onClose: () => void;
}) {
  const { changes, names } = useMemo(() => diff(parsed, { data, cells, roster, demand, month }), [parsed]); // eslint-disable-line react-hooks/exhaustive-deps
  const [choices, setChoices] = useState(() => new Map([...names].map(([k, v]) => [k, v.choice])));
  const [lock, setLock] = useState(true);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Persone attive nel mese, per anno di corso: le scelte per i nomi da controllare.
  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string; year: Year }>();
    for (const d of daysOfMonth(month)) for (const { person, year } of roster.activeOn(d)) if (!m.has(person.id)) m.set(person.id, { id: person.id, name: person.name, year });
    return [...m.values()].sort((a, b) => b.year - a.year || a.name.localeCompare(b.name));
  }, [roster, month]);
  const nameOf = (id: string) => data.people.find((p) => p.id === id)?.name ?? '?';
  const toCheck = [...names].filter(([, v]) => !v.sure).sort((a, b) => a[1].text.localeCompare(b[1].text));
  const shown = (to: string) => {
    if (!to.trim()) return <span className="muted">vuoto</span>;
    const c = choices.get(norm(to));
    if (!c || c.kind === 'ext') return <>{to} <span className="muted">(esterno)</span></>;
    if (c.kind === 'ruota') return <>{to}{/ruota comune/i.test(to) ? '' : <span className="muted"> (ruota comune)</span>}</>;
    return <>{nameOf(c.id)}</>;
  };
  const missing = COLUMNS.map((_, j) => j).filter((j) => !parsed.found.includes(j));

  const apply = () => {
    setData((d) => applyImport(d, month, changes, (t) => choices.get(t) ?? { kind: 'ext' }, lock && !locked));
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal import" onClick={(e) => e.stopPropagation()}>
        <h2>Importa da Excel · {monthLabel(month)}</h2>
        <p className="hint">
          File <b>{file}</b>: {parsed.values.size} giorni, {parsed.found.length} colonne lette. Le celle cambiate diventano modifiche manuali e
          contano in Panoramica e nel bilanciamento. Le colonne e i giorni che mancano nel file restano come sono.
        </p>

        {(parsed.problems.length > 0 || parsed.unknown.length > 0 || missing.length > 0) && (
          <div className="banner import-problems">
            {parsed.problems.map((p, i) => (
              <div key={i}>⚠ {p}</div>
            ))}
            {parsed.unknown.length > 0 && <div>⚠ Colonne del file non riconosciute (ignorate): {parsed.unknown.join('; ')}</div>}
            {missing.length > 0 && <div>Colonne non presenti nel file (restano come sono): {missing.map(columnLabel).join('; ')}</div>}
          </div>
        )}

        {!changes.length ? (
          <p>
            <b>Nessuna differenza</b>: il file e il calendario coincidono.
          </p>
        ) : (
          <>
            {toCheck.length > 0 && (
              <>
                <h3>Nomi da controllare ({toCheck.length})</h3>
                <p className="hint">
                  Questi nomi non corrispondono esattamente a nessuno della scheda Persone. Scegli chi sono: un nome esterno si vede ma non
                  si conta.
                </p>
                <table className="import-names">
                  <tbody>
                    {toCheck.map(([k, v]) => (
                      <tr key={k}>
                        <td>
                          <b>{v.text}</b> <span className="muted">×{v.count}</span>
                        </td>
                        <td>
                          <select value={enc(choices.get(k) ?? v.choice)} onChange={(e) => setChoices((m) => new Map(m).set(k, dec(e.target.value)))}>
                            <option value="ext">Nome esterno (non conta)</option>
                            {v.ruotaOk && <option value="ruota">Ruota comune: {v.text}</option>}
                            {([5, 4, 3] as const).map((y) => (
                              <optgroup key={y} label={`${YEAR_LABEL[y]} anno`}>
                                {people
                                  .filter((p) => p.year === y)
                                  .map((p) => (
                                    <option key={p.id} value={`p:${p.id}`}>
                                      {p.name}
                                    </option>
                                  ))}
                              </optgroup>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            <h3>Celle che cambiano ({changes.length})</h3>
            <div className="import-changes">
              <table>
                <thead>
                  <tr>
                    <th>Giorno</th>
                    <th>Posto</th>
                    <th>Ora nell'app</th>
                    <th>Dal file</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map((ch, i) => {
                    const { dow, day } = dayLabel(ch.date);
                    return (
                      <tr key={i}>
                        <td>
                          {dow} {Number(day)}
                        </td>
                        <td>{columnLabel(ch.col)}</td>
                        <td>{ch.from || <span className="muted">vuoto</span>}</td>
                        <td>
                          <b>{shown(ch.to)}</b>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {!locked && changes.length > 0 && (
          <label>
            <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> Blocca i turni di {monthLabel(month)} dopo
            l'import (nessuno potrà più rigenerarli o modificarli senza admin)
          </label>
        )}
        <p className="hint">Dopo l'import controlla l'elenco di errori e avvisi. Per annullare: Impostazioni → Cronologia modifiche → "Annulla solo questa".</p>
        <div className="modal-actions">
          <button onClick={onClose}>Annulla</button>
          <button className="primary" disabled={!changes.length} onClick={apply}>
            Applica {changes.length} modifiche
          </button>
        </div>
      </div>
    </div>
  );
}
