import { Fragment, useEffect, useMemo, useState } from 'react';
import { ABSENCE_INFO, COLUMNS, EXTERNAL, RUOTA, SLOT_INFO, type AbsenceKind, type Enrollment, type MonthParams, type Person, type SlotCode } from '@medtools/engine';
import { YEAR_LABEL, type AppData, type Cell, type Feedback } from '../store';
import { dayLabel, monthLabel, shortDate } from '../format';

/**
 * Cronologia delle modifiche (vedi functions/api/history.ts), nella scheda Impostazioni.
 * Le scritture vicine nel tempo (meno di SESSION_GAP l'una dall'altra) della stessa persona sono raggruppate in una
 * "sessione", descritta a parole (calendario generato, celle a mano, disponibilità, persone, ...). Con "Dettagli" si vede
 * cosa è cambiato, prima e dopo: griglia del calendario, griglia delle disponibilità, elenco del resto.
 * Per ogni sessione: "Annulla solo questa" (rimette com'erano i record della sessione) o "Torna a prima" (tutti i dati).
 */

interface Row {
  t: number;
  kind: string;
  scope: string;
  n: number;
  del: number;
  sugg: number;
  dates: string | null;
  who: string | null;
  note: string | null;
  vals: string | null;
}

interface Part {
  kind: string;
  scope: string;
  n: number;
  del: number;
  sugg: number;
  dates: Set<string>;
  vals: string[];
  /** Quante scritture (istanti) sono confluite qui: se più di una, lo stesso record può essere contato più volte. */
  writes: number;
}

interface Session {
  first: number;
  last: number;
  who?: string;
  note?: string;
  parts: Map<string, Part>;
}

type Area = 'cal' | 'disp' | 'pers' | 'altro';
interface Line {
  area: Area;
  months: string[];
  icon: string;
  text: string;
}

interface DetailRow {
  k: string;
  before: string | null;
  after: string | null;
  now: string | null;
}

const SESSION_GAP = 5 * 60_000;
const AREAS: [Area | 'all', string][] = [
  ['all', 'Tutto'],
  ['cal', 'Calendario'],
  ['disp', 'Disponibilità'],
  ['pers', 'Persone'],
  ['altro', 'Altro'],
];

const KIND_LABEL: Record<string, string> = {
  person: 'persone',
  enrollment: 'periodi',
  year: 'anno',
  absence: 'disponibilità',
  params: 'parametri',
  cell: 'celle del calendario',
  ruota: 'nomi della ruota comune',
  lock: 'blocco turni',
  gen: 'generazioni',
  fb: 'segnalazioni',
  fbvote: '+1 alle segnalazioni',
};

const MONTH_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

const when = (t: number) =>
  new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const time = (t: number) => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

/** Giorni in forma breve: "3–9, 17 gen" o "28–30 nov, 1–3 dic"; oltre 12 giorni solo il numero e gli estremi. */
export function compactDates(list: Iterable<string>): string {
  const dates = [...new Set(list)].filter(Boolean).sort();
  if (!dates.length) return '';
  const dm = (d: string) => `${Number(d.slice(8, 10))} ${MONTH_SHORT[Number(d.slice(5, 7)) - 1]}`;
  if (dates.length > 12) return `${dates.length} giorni, ${dm(dates[0])} – ${dm(dates[dates.length - 1])}`;
  const out: string[] = [];
  let month = '';
  let runs: string[] = [];
  const close = () => {
    if (runs.length) out.push(`${runs.join(', ')} ${MONTH_SHORT[Number(month.slice(5, 7)) - 1]}`);
    runs = [];
  };
  for (let i = 0; i < dates.length; ) {
    const d = dates[i];
    if (d.slice(0, 7) !== month) {
      close();
      month = d.slice(0, 7);
    }
    let j = i;
    while (j + 1 < dates.length && dates[j + 1].slice(0, 7) === month && Number(dates[j + 1].slice(8)) === Number(dates[j].slice(8)) + 1) j++;
    runs.push(j > i ? `${Number(d.slice(8))}–${Number(dates[j].slice(8))}` : `${Number(d.slice(8))}`);
    i = j + 1;
  }
  close();
  return out.join(', ');
}

export function buildSessions(rows: Row[]): Session[] {
  const out: Session[] = [];
  let lastT = -1;
  for (const r of rows) {
    const note = r.note && r.note !== 'base' ? r.note : undefined;
    const who = r.who ?? undefined;
    let cur = out[out.length - 1];
    const sameT = r.t === lastT;
    if (!cur || (!sameT && (cur.note || note || cur.who !== who || cur.first - r.t >= SESSION_GAP))) {
      cur = { first: r.t, last: r.t, who, note, parts: new Map() };
      out.push(cur);
    }
    cur.first = r.t;
    lastT = r.t;
    const key = `${r.kind}|${r.scope}`;
    const p = cur.parts.get(key) ?? { kind: r.kind, scope: r.scope, n: 0, del: 0, sugg: 0, dates: new Set<string>(), vals: [], writes: 0 };
    p.n += r.n;
    p.writes++;
    p.del += r.del;
    p.sugg += r.sugg;
    for (const d of r.dates?.split(',') ?? []) p.dates.add(d);
    if (r.vals) p.vals.push(...r.vals.split('\x1e'));
    cur.parts.set(key, p);
  }
  return out;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function listNames(names: string[], max = 5): string {
  return names.length > max ? `${names.slice(0, max).join(', ')} e altri ${names.length - max}` : names.join(', ');
}

/** Descrizione a parole di una sessione: una riga per mese del calendario, mese delle disponibilità, persone, altro. */
export function describe(s: Session, nameOf: (id: string) => string): Line[] {
  const parts = [...s.parts.values()];
  const lines: Line[] = [];
  const of = (kind: string) => parts.filter((p) => p.kind === kind);

  const calMonths = [...new Set(parts.filter((p) => ['cell', 'ruota', 'gen', 'lock'].includes(p.kind)).map((p) => p.scope))].sort();
  for (const m of calMonths) {
    const get = (kind: string) => parts.find((p) => p.kind === kind && p.scope === m);
    const c = get('cell');
    const r = get('ruota');
    const g = get('gen');
    const l = get('lock');
    const pieces: string[] = [];
    if (g) {
      const names = [...new Set(g.vals.map((v) => (JSON.parse(v) as { name?: string } | null)?.name).filter(Boolean))];
      pieces.push(`generato${names.length ? ` da ${names.join(', ')}` : ''}${c ? ` (${plural(c.n, 'cella cambiata', 'celle cambiate')})` : ''}`);
    } else if (c) {
      const manual = c.n - c.del - c.sugg;
      // Più scritture nella sessione: la stessa cella può essere stata cambiata più volte, si contano le modifiche.
      const unit = c.writes > 1 ? ['modifica', 'modifiche'] : ['cella', 'celle'];
      const what = [
        manual > 0 && `${plural(manual, unit[0], unit[1])} a mano`,
        c.sugg > 0 && `${plural(c.sugg, unit[0], unit[1])} suggerit${c.sugg === 1 ? 'a' : 'e'}`,
        c.del > 0 && `${plural(c.del, unit[0], unit[1])} svuotat${c.del === 1 ? 'a' : 'e'}`,
      ];
      pieces.push(`${what.filter(Boolean).join(', ')} (${compactDates(c.dates)})`);
    }
    if (r) pieces.push(`ruota comune (${compactDates(r.dates)})`);
    if (l) pieces.push(l.del ? 'turni sbloccati' : 'turni bloccati');
    lines.push({ area: 'cal', months: [m], icon: g ? '🗓' : l && !c && !r ? '🔒' : '✎', text: `Calendario ${monthLabel(m)}: ${pieces.join(' · ')}` });
  }

  const byMonth = new Map<string, string[]>();
  for (const p of of('absence')) {
    const dates = [...p.dates];
    for (const m of [...new Set(dates.map((d) => d.slice(0, 7)))].sort()) {
      const list = byMonth.get(m) ?? [];
      list.push(`${nameOf(p.scope)} (${compactDates(dates.filter((d) => d.startsWith(m)))})`);
      byMonth.set(m, list);
    }
  }
  for (const [m, list] of [...byMonth].sort()) {
    lines.push({ area: 'disp', months: [m], icon: '🏖', text: `Disponibilità ${monthLabel(m)}: ${listNames(list.sort())}` });
  }

  const people = new Map<string, string>();
  for (const p of of('person')) people.set(p.scope, p.del === p.n ? `${nameOf(p.scope)} (tolto)` : nameOf(p.scope));
  for (const p of of('enrollment')) if (!people.has(p.scope)) people.set(p.scope, `${nameOf(p.scope)} (periodi)`);
  if (people.size) lines.push({ area: 'pers', months: [], icon: '👤', text: `Persone: ${listNames([...people.values()].sort())}` });

  for (const p of of('year')) lines.push({ area: 'altro', months: [], icon: '⚙', text: `Anno ${p.scope}: date dell'anno` });
  for (const p of of('params')) lines.push({ area: 'altro', months: [p.scope], icon: '⚙', text: `Parametri ${monthLabel(p.scope)}: esami e assenze collettive` });
  const fb = of('fb').length + of('fbvote').length;
  if (fb) lines.push({ area: 'altro', months: [], icon: '💬', text: `Segnalazioni: ${plural(fb, 'modifica', 'modifiche')}` });
  const known = new Set(['cell', 'ruota', 'gen', 'lock', 'absence', 'person', 'enrollment', 'year', 'params', 'fb', 'fbvote']);
  for (const p of parts.filter((x) => !known.has(x.kind))) lines.push({ area: 'altro', months: [], icon: '⚙', text: `${p.kind}: ${p.n}` });
  return lines;
}

function noteLabel(note: string | undefined): string | null {
  if (note?.startsWith('restore:')) return `Ripristino: tutti i dati come il ${when(Number(note.slice(8)))}`;
  if (note?.startsWith('undo:')) return `Annullata la modifica del ${when(Number(note.slice(5).split('-')[0]))}`;
  if (note === 'import:excel') return 'Import da Excel';
  return note ? `Nota: ${note}` : null;
}

async function call<T>(url = '/api/history', init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'content-type': 'application/json' }, credentials: 'same-origin' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { message?: string }).message ?? `Errore ${res.status}`);
  return body as T;
}

const countsText = (counts: Record<string, number>) =>
  Object.entries(counts)
    .map(([k, n]) => `${n} ${KIND_LABEL[k] ?? k}`)
    .join(', ');

export function HistoryPanel({ data, onRestored }: { data: AppData; onRestored: () => Promise<void> }) {
  const [list, setList] = useState<{ from: number; start: number; rows: Row[] }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [area, setArea] = useState<Area | 'all'>('all');
  const [month, setMonth] = useState('');
  const [who, setWho] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, DetailRow[] | string>>({});

  /** Prima finestra (ultime due settimane); "Mostra modifiche più vecchie" carica le finestre precedenti. */
  const load = () =>
    call<{ from: number; start: number; rows: Row[] }>()
      .then((r) => {
        setList(r);
        setDetails({});
        setError('');
      })
      .catch((e: Error) => setError(e.message));

  const loadMore = () => {
    if (!list) return;
    setLoadingMore(true);
    call<{ from: number; start: number; rows: Row[] }>(`/api/history?until=${list.start}`)
      .then((r) => setList({ from: r.from, start: r.start, rows: [...list.rows, ...r.rows] }))
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoadingMore(false));
  };

  useEffect(() => {
    load();
  }, []);

  const nameOf = useMemo(() => {
    const names = new Map(data.people.map((p) => [p.id, p.name]));
    return (id: string) => names.get(id) ?? id;
  }, [data.people]);

  const sessions = useMemo(() => buildSessions(list?.rows ?? []), [list]);
  const described = useMemo(() => sessions.map((s) => ({ s, lines: describe(s, nameOf) })), [list, nameOf]);
  const months = useMemo(() => [...new Set(described.flatMap((d) => d.lines.flatMap((l) => l.months)))].sort().reverse(), [described]);
  const whos = useMemo(() => [...new Set(described.map((d) => d.s.who ?? ''))].sort(), [described]);
  const filtered = described.filter(
    ({ s, lines }) =>
      (!who || (s.who ?? '') === who) &&
      ((area === 'all' && !month) || lines.some((l) => (area === 'all' || l.area === area) && (!month || l.months.includes(month)))),
  );

  const toggle = (s: Session) => {
    if (open === s.last) return setOpen(null);
    setOpen(s.last);
    if (!details[s.last])
      call<{ rows: DetailRow[] }>(`/api/history?from=${s.first}&to=${s.last}`)
        .then((r) => setDetails((d) => ({ ...d, [s.last]: r.rows })))
        .catch((e: Error) => setDetails((d) => ({ ...d, [s.last]: e.message })));
  };

  const run = async (fn: () => Promise<void>, what: string) => {
    setBusy(true);
    try {
      await onRestored(); // prima salva eventuali modifiche in sospeso
      await fn();
    } catch (e) {
      alert(`${what} non riuscito: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const restore = (s: Session) =>
    run(async () => {
      const at = s.first - 1;
      const post = (dryRun: boolean) => call<{ changed: number; counts: Record<string, number> }>(undefined, { method: 'POST', body: JSON.stringify({ at, dryRun }) });
      const preview = await post(true);
      if (!preview.changed) return alert('I dati sono già uguali a quella versione: niente da ripristinare.');
      const ok = confirm(
        `Riportare TUTTI i dati a com'erano il ${when(at)}?\n\n` +
          `Cambiano ${preview.changed} elementi (${countsText(preview.counts)}).\n` +
          `Si perdono anche le modifiche fatte dopo, da chiunque. Per togliere solo questa modifica usa "Annulla solo questa".\n` +
          `Il ripristino si può annullare dalla stessa lista.`,
      );
      if (!ok) return;
      await post(false);
      await onRestored();
      await load();
    }, 'Ripristino');

  const undo = (s: Session) =>
    run(async () => {
      const undoRange = { from: s.first, to: s.last };
      const post = (dryRun: boolean, overwrite: boolean) =>
        call<{ changed: number; conflicts: number; counts: Record<string, number> }>(undefined, {
          method: 'POST',
          body: JSON.stringify({ undo: undoRange, dryRun, overwrite }),
        });
      const preview = await post(true, false);
      if (!preview.changed && !preview.conflicts) return alert('Questa modifica è già stata annullata: niente da fare.');
      let overwrite = false;
      if (preview.changed) {
        const ok = confirm(
          `Annullare solo la modifica del ${when(s.first)}${s.who ? ` (${s.who})` : ''}?\n\n` +
            `Tornano com'erano prima ${preview.changed} elementi (${countsText(preview.counts)}). Le altre modifiche restano.`,
        );
        if (!ok) return;
      }
      if (preview.conflicts) {
        overwrite = confirm(
          `${plural(preview.conflicts, 'elemento è stato modificato', 'elementi sono stati modificati')} di nuovo dopo questa modifica.\n\n` +
            `OK = rimetti anche quelli com'erano prima (si perde la modifica successiva).\n` +
            `Annulla = lasciali come sono adesso.`,
        );
        if (!overwrite && !preview.changed) return;
      }
      await post(false, overwrite);
      await onRestored();
      await load();
    }, 'Annullamento');

  return (
    <>
      <h3>Cronologia modifiche</h3>
      <p className="hint">
        Ogni modifica ai dati condivisi viene registrata: calendario (generato o a mano), disponibilità, persone, parametri, segnalazioni. Le
        modifiche della stessa persona a pochi minuti l'una dall'altra sono raggruppate; con <b>Dettagli</b> si vede cosa è cambiato (barrato =
        prima). <b>Annulla solo questa</b> rimette com'erano solo gli elementi di quella modifica; <b>Torna a prima</b> riporta <b>tutti</b> i
        dati a com'erano prima, perdendo anche le modifiche successive. Il nome è quello dato al login (registrato dal 01/12/2026).
      </p>
      <div className="hist-filters">
        <span className="seg">
          {AREAS.map(([id, label]) => (
            <button key={id} className={area === id ? 'active' : ''} onClick={() => setArea(id)}>
              {label}
            </button>
          ))}
        </span>
        <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Mese">
          <option value="">Tutti i mesi</option>
          {months.map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
        <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Chi">
          <option value="">Tutte le persone</option>
          {whos.map((w) => (
            <option key={w} value={w}>
              {w || 'nome non registrato'}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="login-error">{error}</p>}
      {!list && !error && <p className="muted">Caricamento…</p>}
      {list && filtered.length === 0 && <p className="muted">Nessuna modifica {described.length ? 'con questi filtri' : 'registrata finora'}.</p>}
      {list && filtered.length > 0 && (
        <ul className="history">
          {filtered.map(({ s, lines }) => {
            const special = noteLabel(s.note);
            const d = details[s.last];
            return (
              <li key={s.last} className={open === s.last ? 'open' : ''}>
                <div className="hist-head">
                  <span>
                    {when(s.first)}
                    {s.last - s.first >= 60_000 && `–${time(s.last)}`} · <b>{s.who ?? 'nome non registrato'}</b>
                  </span>
                  <span className="hist-actions">
                    <button className="link" onClick={() => toggle(s)} aria-expanded={open === s.last}>
                      {open === s.last ? 'Chiudi ▴' : 'Dettagli ▾'}
                    </button>
                    <button disabled={busy} onClick={() => undo(s)} title="Rimette com'erano solo gli elementi cambiati in questa modifica">
                      Annulla solo questa
                    </button>
                    <button className="danger" disabled={busy} onClick={() => restore(s)} title="Riporta tutti i dati a com'erano prima di questa modifica">
                      Torna a prima
                    </button>
                  </span>
                </div>
                <ul className="hist-lines">
                  {special && <li className="hist-special">{s.note?.startsWith('restore:') || s.note?.startsWith('undo:') ? '↩' : '📥'} {special}</li>}
                  {lines.map((l, i) => (
                    <li key={i}>
                      <span aria-hidden="true">{l.icon}</span> {l.text}
                    </li>
                  ))}
                </ul>
                {open === s.last &&
                  (d === undefined ? (
                    <p className="muted">Caricamento…</p>
                  ) : typeof d === 'string' ? (
                    <p className="login-error">{d}</p>
                  ) : (
                    <SessionDetail rows={d} data={data} />
                  ))}
              </li>
            );
          })}
        </ul>
      )}
      {list && (
        <p className="hint">
          Mostrate le modifiche dal {when(list.start)}.{' '}
          {list.start > list.from ? (
            <button className="link" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? 'Caricamento…' : 'Mostra modifiche più vecchie'}
            </button>
          ) : (
            'La cronologia non va più indietro (al massimo 90 giorni).'
          )}
        </p>
      )}
    </>
  );
}

// ---------- Dettaglio di una sessione ----------

const parse = <T,>(v: string | null): T | null => (v === null ? null : (JSON.parse(v) as T));

function colLabel(slot: SlotCode, idx: number): string {
  if (slot === 'PS_NOTTE') return idx ? 'Notte 2° (RC / IV)' : 'Notte PS';
  const label = SLOT_INFO[slot]?.label ?? slot;
  return COLUMNS.filter((c) => c.slot === slot).length > 1 ? `${label} ${idx + 1}` : label;
}

function SessionDetail({ rows, data }: { rows: DetailRow[]; data: AppData }) {
  const changed = rows.filter((r) => r.before !== r.after);
  const names = new Map(data.people.map((p) => [p.id, p.name]));
  for (const r of changed)
    if (r.k.startsWith('person:')) for (const v of [r.before, r.after]) if (v) names.set(r.k.slice(7), (JSON.parse(v) as Person).name);
  const nameOf = (id: string) => names.get(id) ?? id;
  const whoText = (who: string | undefined) =>
    !who ? '' : who === RUOTA ? 'Ruota comune' : who.startsWith(EXTERNAL) ? who.slice(EXTERNAL.length) : nameOf(who);

  if (!changed.length) return <p className="muted">Nessun cambiamento effettivo: i valori scritti erano uguali a quelli di prima.</p>;
  const later = changed.filter((r) => r.now !== r.after).length;

  // Calendario: mese → giorno → colonna → prima/dopo.
  const cal = new Map<string, Map<string, Map<string, DetailRow>>>();
  const add = (month: string, date: string, col: string, r: DetailRow) => {
    const days = cal.get(month) ?? new Map<string, Map<string, DetailRow>>();
    const cols = days.get(date) ?? new Map<string, DetailRow>();
    cols.set(col, r);
    days.set(date, cols);
    cal.set(month, days);
  };
  // Disponibilità: mese → persona → giorno → prima/dopo.
  const disp = new Map<string, Map<string, Map<string, DetailRow>>>();
  const other: DetailRow[] = [];
  for (const r of changed) {
    const kind = r.k.slice(0, r.k.indexOf(':'));
    const rest = r.k.slice(kind.length + 1);
    if (kind === 'cell') add(rest.slice(0, 7), rest.slice(8, 18), rest.slice(19), r);
    else if (kind === 'ruota') add(rest.slice(0, 7), rest, 'RUOTA', r);
    else if (kind === 'absence') {
      const [pid, date] = rest.split('|');
      const people = disp.get(date.slice(0, 7)) ?? new Map<string, Map<string, DetailRow>>();
      const days = people.get(pid) ?? new Map<string, DetailRow>();
      days.set(date, r);
      people.set(pid, days);
      disp.set(date.slice(0, 7), people);
    } else other.push(r);
  }

  const diffCell = (r: DetailRow | undefined, text: (v: string | null) => string, key: string, title?: string) => {
    if (!r) return <td key={key} />;
    const before = text(r.before);
    const after = text(r.after);
    const now = r.now !== r.after ? text(r.now) : null;
    return (
      <td
        key={key}
        className={`chg${now !== null ? ' later' : ''}`}
        title={[title, now !== null && `Modificata di nuovo dopo: ora ${now || 'vuota'}`].filter(Boolean).join(' · ') || undefined}
      >
        {before && <s>{before}</s>}
        {before && after && ' '}
        {after}
      </td>
    );
  };
  const cellText = (v: string | null) => whoText(parse<Cell>(v)?.who);
  const sourceOf = (r: DetailRow) => (parse<Cell>(r.after)?.source === 'manual' ? 'a mano' : r.after ? 'suggerita' : 'svuotata');

  return (
    <div className="hist-detail">
      {later > 0 && (
        <p className="hint">
          <span className="later-mark" /> {plural(later, 'elemento è stato modificato', 'elementi sono stati modificati')} di nuovo dopo (bordo
          tratteggiato; il valore attuale è nel tooltip).
        </p>
      )}
      {[...cal].sort().map(([month, days]) => {
        const used = new Set([...days.values()].flatMap((c) => [...c.keys()]));
        const cols = COLUMNS.map((c) => `${c.slot}#${c.idx}`).filter((k) => used.has(k));
        if (used.has('RUOTA')) cols.push('RUOTA');
        const label = (k: string) => (k === 'RUOTA' ? 'Nome ruota comune' : colLabel(k.split('#')[0] as SlotCode, Number(k.split('#')[1])));
        return (
          <Fragment key={`cal${month}`}>
            <h4>Calendario {monthLabel(month)}</h4>
            <div className="table-wrap hist-table">
              <table className="mini">
                <thead>
                  <tr>
                    <th>Giorno</th>
                    {cols.map((k) => (
                      <th key={k}>{label(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...days].sort().map(([date, row]) => {
                    const { dow, day } = dayLabel(date);
                    return (
                      <tr key={date}>
                        <th>
                          {dow} {day}
                        </th>
                        {cols.map((k) => {
                          const r = row.get(k);
                          return k === 'RUOTA'
                            ? diffCell(r, (v) => parse<string>(v) ?? '', k)
                            : diffCell(r, cellText, k, r && sourceOf(r));
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Fragment>
        );
      })}
      {[...disp].sort().map(([month, people]) => {
        const dates = [...new Set([...people.values()].flatMap((d) => [...d.keys()]))].sort();
        const absText = (v: string | null) => {
          const k = parse<AbsenceKind>(v);
          return k ? ABSENCE_INFO[k]?.short ?? k : '';
        };
        return (
          <Fragment key={`disp${month}`}>
            <h4>Disponibilità {monthLabel(month)}</h4>
            <div className="table-wrap hist-table">
              <table className="mini">
                <thead>
                  <tr>
                    <th>Persona</th>
                    {dates.map((d) => {
                      const { dow, day } = dayLabel(d);
                      return (
                        <th key={d}>
                          {dow}
                          <br />
                          {day}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {[...people]
                    .sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])))
                    .map(([pid, days]) => (
                      <tr key={pid}>
                        <th>{nameOf(pid)}</th>
                        {dates.map((d) => diffCell(days.get(d), absText, d))}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Fragment>
        );
      })}
      {other.length > 0 && (
        <>
          <h4>Altre modifiche</h4>
          <ul className="hist-other">
            {other.map((r) => (
              <li key={r.k} className={r.now !== r.after ? 'later' : ''}>
                <OtherChange r={r} nameOf={nameOf} />
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="hint">Barrato = prima; il resto = dopo la modifica. Celle vuote dopo = svuotate.</p>
    </div>
  );
}

function OtherChange({ r, nameOf }: { r: DetailRow; nameOf: (id: string) => string }) {
  const kind = r.k.slice(0, r.k.indexOf(':'));
  const rest = r.k.slice(kind.length + 1);
  let label: string;
  let desc: (v: string) => string;
  switch (kind) {
    case 'person':
      label = 'Persona';
      desc = (v) => {
        const p = JSON.parse(v) as Person;
        return `${p.name}${p.bambiInterest ? ', interesse Bambi' : ''}`;
      };
      break;
    case 'enrollment':
      label = `Periodo di ${nameOf(rest.split('|')[0])}`;
      desc = (v) => {
        const e = JSON.parse(v) as Enrollment;
        return `${YEAR_LABEL[e.year]} anno dal ${shortDate(e.activeFrom)}${e.activeTo ? ` al ${shortDate(e.activeTo)}` : ''}${e.covers ? ` · copre ${e.covers.join(', ') || 'niente'}` : ''}`;
      };
      break;
    case 'year':
      label = `Anno ${rest}`;
      desc = (v) => `ultimo giorno del V anno ${shortDate((JSON.parse(v) as { vLastDay: string }).vLastDay)}`;
      break;
    case 'params':
      label = `Parametri ${monthLabel(rest)}`;
      desc = (v) => {
        const p = JSON.parse(v) as MonthParams;
        return p.exams.length
          ? `esami: ${p.exams.map((e) => `${shortDate(e.date)} ${e.years.map((y) => YEAR_LABEL[y]).join('/')}${e.nightOnly ? ' (notte)' : ''}`).join('; ')}`
          : 'nessun esame';
      };
      break;
    case 'lock':
      label = `Turni di ${monthLabel(rest)}`;
      desc = () => 'bloccati';
      break;
    case 'gen':
      label = `Generazione ${monthLabel(rest.slice(0, 7))}`;
      desc = (v) => `da ${(JSON.parse(v) as { name: string }).name}`;
      break;
    case 'fb':
      label = 'Segnalazione';
      desc = (v) => {
        const f = JSON.parse(v) as Feedback;
        const text = f.text.length > 80 ? `${f.text.slice(0, 80)}…` : f.text;
        return `«${text}» (${f.status === 'done' ? 'fatta' : f.status === 'wontfix' ? 'non si fa' : 'aperta'})`;
      };
      break;
    case 'fbvote':
      label = `+1 di ${rest.split('|')[1] ?? ''}`;
      desc = () => 'messo';
      break;
    default:
      label = r.k;
      desc = (v) => (v.length > 80 ? `${v.slice(0, 80)}…` : v);
  }
  const text = (v: string | null) => {
    try {
      return v === null ? null : desc(v);
    } catch {
      return v;
    }
  };
  const before = text(r.before);
  const after = text(r.after);
  return (
    <>
      <b>{label}</b>: {before === null ? <i>nuovo</i> : <s>{before}</s>} → {after === null ? <i>tolto</i> : after}
      {r.now !== r.after && <span className="muted"> (modificato di nuovo dopo)</span>}
    </>
  );
}
