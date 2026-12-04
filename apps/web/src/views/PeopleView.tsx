import { useMemo, useState } from 'react';
import {
  ALL_COVERS,
  COVER_GROUPS,
  YEAR_COVER_GROUPS,
  addDays,
  coversOf,
  makeRoster,
  type AcademicYear,
  type CoverGroup,
  type Enrollment,
  type Year,
} from '@medtools/engine';
import { YEAR_LABEL, academicYearFor, engineInput, newId } from '../store';
import { todayISO, type ViewProps } from '../format';

function nextYearId(id: string): string {
  const s = Number(id.slice(0, 4)) + 1;
  return `${s}/${String((s + 1) % 100).padStart(2, '0')}`;
}

export function PeopleView({ data, setData, month }: ViewProps) {
  const ay = academicYearFor(data, month);
  const firstDay = `${month}-01`;
  // Di default la composizione di oggi, se oggi cade nell'anno di specializzazione del mese scelto.
  const today = todayISO();
  const [refDate, setRefDate] = useState(today >= ay.start && today <= ay.end ? today : firstDay);
  const roster = useMemo(() => makeRoster(engineInput(data, month)), [data, month]);
  const compDate = refDate < ay.start || refDate > ay.end ? firstDay : refDate;
  const composition = roster.activeOn(compDate);

  const [name, setName] = useState('');
  const [year, setYear] = useState<Year>(3);
  const [from, setFrom] = useState(firstDay);

  const enrolledThisYear = data.enrollments.filter((e) => e.academicYear === ay.id);
  const enrolledIds = new Set(enrolledThisYear.map((e) => e.personId));
  const others = data.people.filter((p) => !enrolledIds.has(p.id));
  const nameOf = (id: string) => data.people.find((p) => p.id === id)?.name ?? '?';

  // Confronto per contenuto, non per riferimento: i dati possono essere stati ricaricati dal server nel frattempo.
  const same = (a: Enrollment, b: Enrollment) => a.personId === b.personId && a.academicYear === b.academicYear && a.activeFrom === b.activeFrom;
  const updateEnrollment = (e: Enrollment, patch: Partial<Enrollment>) =>
    setData((d) => ({ ...d, enrollments: d.enrollments.map((x) => (same(x, e) ? { ...x, ...patch } : x)) }));

  // Una riga per persona, con tutti i suoi periodi di attività nell'anno (uscite e rientri).
  const personRows = useMemo(() => {
    const byPerson = new Map<string, Enrollment[]>();
    for (const e of enrolledThisYear) byPerson.set(e.personId, [...(byPerson.get(e.personId) ?? []), e]);
    return [...byPerson]
      .flatMap(([id, periods]) => {
        const person = data.people.find((x) => x.id === id);
        if (!person) return [];
        periods.sort((a, b) => a.activeFrom.localeCompare(b.activeFrom));
        return [{ person, periods, year: periods[periods.length - 1].year }];
      })
      .sort((a, b) => b.year - a.year || a.person.name.localeCompare(b.person.name));
  }, [enrolledThisYear, data.people]);

  /** L'anno di corso vale per tutti i periodi della persona in quell'anno. */
  const setYearOf = (personId: string, y: Year) =>
    setData((d) => ({
      ...d,
      enrollments: d.enrollments.map((x) => (x.personId === personId && x.academicYear === ay.id ? { ...x, year: y } : x)),
    }));

  /**
   * Spunta o toglie una tipologia in un periodo. La prima volta la vecchia casella "No OBI" della persona diventa
   * l'OBI non spuntato in tutti i suoi periodi, poi si toglie. Con tutte spuntate si torna al default (nessun campo).
   */
  const toggleCover = (e: Enrollment, g: CoverGroup, on: boolean) =>
    setData((d) => {
      const person = d.people.find((x) => x.id === e.personId);
      const enrollments = d.enrollments.map((x) => {
        if (x.personId !== e.personId) return x;
        let covers = coversOf(person, x);
        if (same(x, e)) covers = on ? [...covers, g] : covers.filter((c) => c !== g);
        else if (!person?.noObi) return x;
        const sorted = ALL_COVERS.filter((c) => covers.includes(c));
        const { covers: _old, ...rest } = x;
        return sorted.length === ALL_COVERS.length ? rest : { ...rest, covers: sorted };
      });
      const people = person?.noObi ? d.people.map((x) => (x.id === person.id ? { ...x, noObi: undefined } : x)) : d.people;
      return { ...d, people, enrollments };
    });

  const setFromOf = (e: Enrollment, activeFrom: string) => {
    if (enrolledThisYear.some((x) => x.personId === e.personId && x.activeFrom === activeFrom && !same(x, e))) {
      alert('Esiste già un periodo che inizia in quel giorno.');
      return;
    }
    updateEnrollment(e, { activeFrom });
  };

  /** Nuovo periodo dopo l'ultimo: se l'ultimo non ha una fine, la si chiede prima. */
  const addPeriod = (personId: string, y: Year, periods: Enrollment[]) => {
    const last = periods[periods.length - 1];
    if (!last.activeTo) {
      alert('Prima indica fino a quando è attivo il periodo attuale (data di uscita), poi aggiungi il rientro.');
      return;
    }
    const start = addDays(last.activeTo, 1);
    if (start > ay.end) {
      alert('Il periodo attuale arriva già a fine anno.');
      return;
    }
    setData((d) => ({ ...d, enrollments: [...d.enrollments, { personId, academicYear: ay.id, year: y, activeFrom: start }] }));
  };

  const addPerson = () => {
    if (!name.trim()) return;
    const id = newId(name);
    setData((d) => ({
      ...d,
      people: [...d.people, { id, name: name.trim(), bambiInterest: false }],
      enrollments: [...d.enrollments, { personId: id, academicYear: ay.id, year, activeFrom: from }],
    }));
    setName('');
  };

  const reactivate = (personId: string, y: Year) =>
    setData((d) => ({
      ...d,
      enrollments: [...d.enrollments, { personId, academicYear: ay.id, year: y, activeFrom: from < ay.start ? ay.start : from }],
    }));

  const nextId = nextYearId(ay.id);
  const hasNext = data.academicYears.some((a) => a.id === nextId);
  const openNextYear = () => {
    const s = Number(nextId.slice(0, 4));
    const next: AcademicYear = { id: nextId, start: `${s}-11-01`, end: `${s + 1}-10-31`, vLastDay: `${s + 1}-10-27` };
    // Promozione automatica: III → IV, IV → V. Il V anno esce. Chi era già uscito non passa.
    const promoted: Enrollment[] = enrolledThisYear
      .filter((e) => e.year < 5 && (!e.activeTo || e.activeTo >= ay.end))
      .map((e) => ({ personId: e.personId, academicYear: nextId, year: (e.year + 1) as Year, activeFrom: next.start }));
    if (!confirm(`Aprire l'anno ${nextId}? Passano d'anno ${promoted.length} persone; il V anno esce. Poi potrai aggiungere il nuovo III anno.`))
      return;
    setData((d) => ({ ...d, academicYears: [...d.academicYears, next], enrollments: [...d.enrollments, ...promoted] }));
  };

  return (
    <section>
      <div className="toolbar">
        <h2>Persone · anno {ay.id}</h2>
        {!hasNext && <button onClick={openNextYear}>Apri anno {nextId} (passaggio d'anno)</button>}
      </div>

      <h3>
        Composizione al{' '}
        <input type="date" value={refDate} min={ay.start} max={ay.end} onChange={(e) => setRefDate(e.target.value)} />
      </h3>
      <div className="composition">
        {([5, 4, 3] as const).map((y) => {
          const list = composition.filter((x) => x.year === y);
          return (
            <div key={y} className={`comp y${y}`}>
              <div className="comp-head">
                {YEAR_LABEL[y]} anno <span>{list.length}</span>
              </div>
              <ul>
                {list.map((x) => (
                  <li key={x.person.id}>{x.person.name}</li>
                ))}
                {!list.length && <li className="muted">nessuno</li>}
              </ul>
              {list.length > 0 && (
                <div className="comp-covers" title="Quante persone coprono ogni tipologia di turno (caselle «Turni che copre»)">
                  Coprono:{' '}
                  {COVER_GROUPS.filter((g) => ['yes', 'manual'].includes(YEAR_COVER_GROUPS[y][g.id] ?? '')).map((g, k) => {
                    const c = list.filter((x) => roster.coversOn(x.person.id, compDate).includes(g.id)).length;
                    return (
                      <span key={g.id} className={c < list.length ? 'less' : ''}>
                        {k > 0 && ' · '}
                        {g.label} {c}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        <div className="comp ruota">
          <div className="comp-head">Ruota comune</div>
          <ul>
            <li className="muted">persone a caso, non in anagrafica</li>
          </ul>
        </div>
      </div>

      <h3>Iscritti all'anno {ay.id}</h3>
      <div className="help-box">
        <b>Turni che copre: come funzionano le caselle</b>
        <ul>
          <li>
            Ogni <b>periodo di attività</b> ha le sue caselle. La spunta <b>✓</b> indica i turni che la persona <b>copre</b> in quel periodo:
            quando premi <i>Genera suggerimenti</i> il motore le assegna <b>solo</b> turni delle tipologie spuntate. Esempio: con solo{' '}
            <i>OBI</i> spuntato, la persona riceve solo turni di OBI (compreso il weekend di OBI), mai PS o notti.
          </li>
          <li>
            <b>Di default sono tutte spuntate</b>: la persona copre tutti i turni previsti per il suo anno di corso. Togliendo una spunta
            si toglie quella tipologia; rimettendole tutte si torna al default.
          </li>
          <li>
            Le caselle possono solo <b>restringere</b>, non aggiungere: valgono sempre prima le <b>regole del suo anno di corso</b> (scheda
            Regole). Per questo ogni anno mostra solo le caselle dei turni che le regole gli danno; dove c'è «—» quell'anno non copre mai
            quel turno (es. il III anno non fa OBI). Le caselle su fondo grigio riguardano turni che quell'anno copre solo negli ultimi
            giorni di ottobre, quando il V anno è già uscito.
          </li>
          <li>
            Le tipologie: <b>PS giorno</b> = alti, verdi e autonomo (mattina, pomeriggio e 12h nel weekend); <b>Turno lungo</b> = PS dalle
            12 alle 18 (solo V e IV anno, si assegna solo a mano: togli la spunta a chi non vuole farlo, così nel Calendario compare un
            avviso se lo si mette lì; non cambia il bilanciamento); <b>Notte PS</b> = tutte le
            notti, anche il secondo posto; <b>OBI</b>; <b>Ped Urg</b>, compreso il blocco del weekend; <b>Ambulatorio</b>. Bambi dipende
            solo dalla colonna «Bambi»; i reparti facoltativi si assegnano solo a mano.
          </li>
          <li>
            <b>A mano</b>, nel Calendario, si può comunque mettere la persona in qualsiasi turno: compare un avviso «Scheda Persone: non
            copre …», non un blocco.
          </li>
          <li>
            <b>Bilanciamento</b>: chi ha almeno una casella tolta viene confrontato con gli altri del suo anno <b>solo sui turni che copre</b>{' '}
            (es. sul numero di OBI), non sul totale dei turni, sui giorni di weekend e sui festivi. Farà quindi in genere meno turni in
            totale, ma non riceverà più OBI degli altri per «recuperare». Valgono comunque tutte le altre regole (smonti, una notte a
            settimana, tetto di weekend, indisponibilità).
          </li>
          <li>
            I <b>collegamenti del weekend</b> (notte di venerdì → domenica agli alti, sabato agli alti → notte di domenica, blocco Ped Urg)
            saltano se la persona non copre uno dei due turni: quel posto va a un altro del suo anno.
          </li>
          <li>
            <b>Attenzione ai posti scoperti</b>: se tante persone dello stesso anno tolgono la stessa casella, il motore può non trovare
            nessuno. Nella composizione qui sopra, sotto ogni anno, «Coprono» dice quante persone coprono ogni tipologia alla data scelta.
          </li>
        </ul>
      </div>
      <div className="table-wrap">
        <table className="people">
          <thead>
            <tr>
              <th rowSpan={2}>Nome</th>
              <th rowSpan={2}>Anno</th>
              <th rowSpan={2} title="Uno o più periodi: dal giorno → fino al giorno (incluso)">
                Periodo di attività
              </th>
              <th colSpan={COVER_GROUPS.length} className="group covers-head">
                Turni che copre in questo periodo (✓ = il motore può assegnarli)
              </th>
              <th rowSpan={2}>Bambi</th>
              <th rowSpan={2}></th>
            </tr>
            <tr>
              {COVER_GROUPS.map((g) => (
                <th key={g.id} className="cover-col" title={g.title}>
                  {g.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {personRows.flatMap(({ person: p, periods, year: y }, i) => {
              // Righe del colore dell'anno di corso, con una linea più spessa quando cambia l'anno.
              const sep = i > 0 && personRows[i - 1].year !== y ? ' sep' : '';
              const overlap = periods.some((e, j) => j > 0 && (!periods[j - 1].activeTo || e.activeFrom <= periods[j - 1].activeTo!));
              const n = periods.length;
              // Una riga per periodo: nome, anno, Bambi e "Togli" valgono per tutta la persona.
              return periods.map((e, j) => {
                const covers = coversOf(p, e);
                const last = j === n - 1;
                return (
                  <tr key={`${p.id}|${e.activeFrom}`} className={`y${y}${j === 0 ? sep : ' cont'}`}>
                    {j === 0 && (
                      <>
                        <td rowSpan={n}>
                          <input
                            value={p.name}
                            onChange={(ev) =>
                              setData((d) => ({ ...d, people: d.people.map((x) => (x.id === p.id ? { ...x, name: ev.target.value } : x)) }))
                            }
                          />
                        </td>
                        <td rowSpan={n}>
                          <select value={y} onChange={(ev) => setYearOf(p.id, Number(ev.target.value) as Year)}>
                            {([3, 4, 5] as const).map((yy) => (
                              <option key={yy} value={yy}>
                                {YEAR_LABEL[yy]}
                              </option>
                            ))}
                          </select>
                        </td>
                      </>
                    )}
                    <td className="periods">
                      <div className="period-row">
                        <input
                          type="date"
                          aria-label="Attivo dal"
                          value={e.activeFrom}
                          onChange={(ev) => ev.target.value && setFromOf(e, ev.target.value)}
                        />
                        <span className="muted">→</span>
                        <input
                          type="date"
                          aria-label="Attivo fino al"
                          title="Ultimo giorno incluso; vuoto = fino a fine anno"
                          value={e.activeTo ?? ''}
                          onChange={(ev) => updateEnrollment(e, { activeTo: ev.target.value || undefined })}
                        />
                        {n > 1 && (
                          <button
                            className="link danger-link"
                            title="Togli questo periodo"
                            onClick={() => setData((d) => ({ ...d, enrollments: d.enrollments.filter((x) => !same(x, e)) }))}
                          >
                            ×
                          </button>
                        )}
                      </div>
                      {last && (
                        <button className="link" onClick={() => addPeriod(p.id, y, periods)} title="Rientro dopo un'uscita: nuovo periodo di attività">
                          + periodo
                        </button>
                      )}
                      {last && overlap && <div className="period-err">Periodi sovrapposti: correggi le date.</div>}
                    </td>
                    {COVER_GROUPS.map((g) => {
                      const rule = YEAR_COVER_GROUPS[y][g.id];
                      if (!rule)
                        return (
                          <td key={g.id} className="cover-cell muted" title={`Il ${YEAR_LABEL[y]} anno non copre mai questo turno`}>
                            —
                          </td>
                        );
                      const on = covers.includes(g.id);
                      return (
                        <td key={g.id} className={`cover-cell${rule === 'end' ? ' rare' : ''}${on ? '' : ' off'}`}>
                          <input
                            type="checkbox"
                            checked={on}
                            title={
                              (on ? `Copre: ${g.title}` : `Non copre: ${g.title}`) +
                              (rule === 'end' ? `. Per il ${YEAR_LABEL[y]} anno solo negli ultimi giorni di ottobre.` : '') +
                              (rule === 'manual'
                                ? '. Si assegna solo a mano: senza spunta, nel Calendario compare un avviso e la persona non è proposta per primo nel menu.'
                                : '')
                            }
                            onChange={(ev) => toggleCover(e, g.id, ev.target.checked)}
                          />
                        </td>
                      );
                    })}
                    {j === 0 && (
                      <>
                        <td rowSpan={n}>
                          <input
                            type="checkbox"
                            title="Interessata a coprire Bambi (facoltativo)"
                            checked={p.bambiInterest}
                            onChange={(ev) =>
                              setData((d) => ({
                                ...d,
                                people: d.people.map((x) => (x.id === p.id ? { ...x, bambiInterest: ev.target.checked } : x)),
                              }))
                            }
                          />
                        </td>
                        <td rowSpan={n}>
                          <button
                            className="danger"
                            onClick={() => {
                              if (confirm(`Togliere ${p.name} dall'anno ${ay.id}? I turni già assegnati restano nel calendario.`))
                                setData((d) => ({ ...d, enrollments: d.enrollments.filter((x) => !(x.personId === p.id && x.academicYear === ay.id)) }));
                            }}
                          >
                            Togli
                          </button>
                        </td>
                      </>
                    )}
                  </tr>
                );
              });
            })}
          </tbody>
        </table>
      </div>

      <h3>Aggiungi o fai rientrare</h3>
      <div className="form">
        <label>
          Dal giorno <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          Nome <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Cognome" />
        </label>
        <label>
          Anno
          <select value={year} onChange={(e) => setYear(Number(e.target.value) as Year)}>
            {([3, 4, 5] as const).map((y) => (
              <option key={y} value={y}>
                {YEAR_LABEL[y]}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" onClick={addPerson}>
          Aggiungi
        </button>
      </div>
      <p className="hint">
        Per far uscire qualcuno compila la data di fine del periodo (ultimo giorno incluso). Se poi rientra nello stesso anno premi
        "+ periodo" e correggi la data di rientro: una persona può avere più periodi. Chi entra a metà anno parte con il conteggio da zero.
      </p>

      {others.length > 0 && (
        <>
          <h3>Archivio (non iscritti a questo anno)</h3>
          <ul className="archive">
            {others.map((p) => (
              <li key={p.id}>
                {p.name}{' '}
                {([3, 4, 5] as const).map((y) => (
                  <button key={y} onClick={() => reactivate(p.id, y)}>
                    Rientra al {YEAR_LABEL[y]}
                  </button>
                ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
