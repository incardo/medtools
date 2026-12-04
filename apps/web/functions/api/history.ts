/**
 * Cronologia delle modifiche ai dati condivisi, ricostruita dalle scritture registrate (tabella kv_log).
 *
 * GET  /api/history?until=<ms>   → scritture dei WINDOW_DAYS giorni fino a `until` (default: adesso), raggruppate per
 *                                  istante e per "ambito" (mese del calendario, persona delle disponibilità, ...): quante,
 *                                  quali giorni, chi; `start`, l'inizio della finestra (da passare come `until` per la
 *                                  successiva), e `from`, il primo istante da cui la cronologia è completa. A finestre
 *                                  per non leggere ogni volta 90 giorni di righe (limite giornaliero di D1).
 * GET  /api/history?from=&to=    → dettaglio di una sessione di modifiche (scritture tra `from` e `to` inclusi): per ogni
 *                                  record il valore prima della sessione, quello dopo e quello di adesso.
 * POST /api/history  { at, dryRun? }  → riporta ogni record al valore che aveva all'istante `at` ("Torna a prima").
 * POST /api/history  { undo: { from, to }, overwrite?, dryRun? }  → annulla solo la sessione: i record scritti tra
 *                                  `from` e `to` tornano al valore di prima. Quelli modificati di nuovo dopo la sessione
 *                                  (conflitti) si toccano solo con `overwrite`.
 * Ripristini e annullamenti sono scritture come le altre (arrivano a tutti con la sincronizzazione) e finiscono in
 * cronologia (note 'restore:<at>' o 'undo:<from>-<to>'): si possono annullare a loro volta.
 */
import type { Env } from './_env';
import { json } from './_auth';
import { userOf, writeOps } from './data';

type Ctx = Parameters<PagesFunction<Env>>[0];

const DAYS = 90;
const WINDOW_DAYS = 14;
const MAX_ROWS = 6000;
const kindOf = (k: string) => k.slice(0, k.indexOf(':'));

/** Prima di questo istante la cronologia non c'era: i valori più vecchi non sono noti. */
async function historyStart(env: Env): Promise<number> {
  const { results } = await env.DB.prepare("SELECT MAX(t) AS t FROM kv_log WHERE note = 'base'").all<{ t: number | null }>();
  return results[0]?.t ?? 0;
}

/**
 * Ambito e giorno di ogni chiave, calcolati in SQL per non scorrere migliaia di righe nella funzione:
 * cell:YYYY-MM:data|posto → mese + data; ruota:data → mese + data; absence:persona|data → persona + data;
 * enrollment:persona|... → persona; gen:YYYY-MM|ms → mese; fbvote:id|nome → id; il resto → la chiave senza tipo.
 */
const LIST_SQL = `
SELECT t, kind, scope, COUNT(*) AS n, SUM(v IS NULL) AS del, COALESCE(SUM(v LIKE '%"source":"suggested"%'), 0) AS sugg,
       GROUP_CONCAT(DISTINCT d) AS dates, MAX(who) AS who, MAX(note) AS note,
       CASE WHEN kind = 'gen' THEN GROUP_CONCAT(v, char(30)) END AS vals
FROM (
  SELECT t, v, who, note, kind,
    CASE kind WHEN 'cell' THEN substr(rest, 1, 7) WHEN 'ruota' THEN substr(rest, 1, 7) WHEN 'gen' THEN substr(rest, 1, 7)
      WHEN 'absence' THEN substr(rest, 1, instr(rest, '|') - 1) WHEN 'enrollment' THEN substr(rest, 1, instr(rest, '|') - 1)
      WHEN 'fbvote' THEN substr(rest, 1, instr(rest, '|') - 1) ELSE rest END AS scope,
    CASE kind WHEN 'cell' THEN substr(rest, 9, 10) WHEN 'ruota' THEN rest WHEN 'absence' THEN substr(rest, instr(rest, '|') + 1) END AS d
  FROM (SELECT t, v, who, note, substr(k, 1, instr(k, ':') - 1) AS kind, substr(k, instr(k, ':') + 1) AS rest FROM kv_log WHERE t > ?1 AND t <= ?2)
)
GROUP BY t, kind, scope ORDER BY t DESC LIMIT ${MAX_ROWS}`;

/** Record scritti in una sessione: valore prima (ultima scrittura precedente), dopo (ultima della sessione) e attuale. */
const DETAIL_SQL = `
WITH s AS (SELECT k, MIN(id) AS first, MAX(id) AS last FROM kv_log WHERE t BETWEEN ?1 AND ?2 GROUP BY k)
SELECT s.k AS k, l.v AS after,
  (SELECT p.v FROM kv_log p WHERE p.k = s.k AND p.id < s.first ORDER BY p.id DESC LIMIT 1) AS before,
  (SELECT kv.v FROM kv WHERE kv.k = s.k) AS now
FROM s JOIN kv_log l ON l.id = s.last`;

type DetailRow = { k: string; before: string | null; after: string | null; now: string | null };

async function sessionDetail(env: Env, from: number, to: number) {
  const { results } = await env.DB.prepare(DETAIL_SQL).bind(from, to).all<DetailRow>();
  return results;
}

const range = (x: unknown): { from: number; to: number } | null => {
  const r = x as { from?: unknown; to?: unknown } | null;
  return r && typeof r.from === 'number' && typeof r.to === 'number' && Number.isFinite(r.from) && Number.isFinite(r.to) && r.from <= r.to
    ? { from: r.from, to: r.to }
    : null;
};

export async function onRequestGet({ request, env }: Ctx) {
  const params = new URL(request.url).searchParams;
  if (params.has('from')) {
    const r = range({ from: Number(params.get('from')), to: Number(params.get('to')) });
    if (!r) return json(400, { error: 'bad-range' });
    return json(200, { rows: await sessionDetail(env, r.from, r.to) });
  }
  const from = Math.max(await historyStart(env), Date.now() - DAYS * 86_400_000);
  const until = Number(params.get('until')) || Date.now();
  const start = Math.max(from, until - WINDOW_DAYS * 86_400_000);
  const { results } = await env.DB.prepare(LIST_SQL)
    .bind(start, until)
    .all<{ t: number; kind: string; scope: string; n: number; del: number; sugg: number; dates: string | null; who: string | null; note: string | null; vals: string | null }>();
  return json(200, { from, start, rows: results });
}

export async function onRequestPost({ request, env, data }: Ctx) {
  const body = (await request.json().catch(() => ({}))) as { at?: unknown; undo?: unknown; overwrite?: unknown; dryRun?: unknown };
  const counts: Record<string, number> = {};
  const count = (ops: { k: string }[]) => {
    for (const op of ops) counts[kindOf(op.k)] = (counts[kindOf(op.k)] ?? 0) + 1;
  };

  if (body.undo !== undefined) {
    const r = range(body.undo);
    if (!r) return json(400, { error: 'bad-range' });
    if (r.from < (await historyStart(env))) return json(400, { error: 'too-old', message: 'La cronologia non arriva così indietro.' });
    const ops: { k: string; v: string | null }[] = [];
    let conflicts = 0;
    for (const row of await sessionDetail(env, r.from, r.to)) {
      if (row.now === row.before) continue; // già com'era prima
      if (row.now !== row.after) {
        conflicts++; // cambiato di nuovo dopo la sessione
        if (!body.overwrite) continue;
      }
      ops.push({ k: row.k, v: row.before });
    }
    count(ops);
    if (!body.dryRun && ops.length) await writeOps(env, ops, Date.now(), `undo:${r.from}-${r.to}`, userOf(data));
    return json(200, { changed: ops.length, conflicts, counts });
  }

  const at = body.at;
  if (typeof at !== 'number' || !Number.isFinite(at)) return json(400, { error: 'bad-at' });
  if (at < (await historyStart(env))) return json(400, { error: 'too-old', message: 'La cronologia non arriva così indietro.' });

  // Valore di ogni record all'istante `at` (ultima scrittura con t <= at) e valore attuale.
  const past = await env.DB.prepare(
    'SELECT l.k, l.v FROM kv_log l JOIN (SELECT k, MAX(id) AS id FROM kv_log WHERE t <= ?1 GROUP BY k) m ON l.id = m.id',
  )
    .bind(at)
    .all<{ k: string; v: string | null }>();
  const current = await env.DB.prepare('SELECT k, v FROM kv').all<{ k: string; v: string | null }>();

  const then = new Map(past.results.map((r) => [r.k, r.v]));
  const ops: { k: string; v: string | null }[] = [];
  for (const { k, v } of current.results) {
    const old = then.get(k) ?? null; // record nato dopo `at` → va cancellato
    if (old !== v) ops.push({ k, v: old });
  }

  count(ops);
  if (!body.dryRun && ops.length) await writeOps(env, ops, Date.now(), `restore:${at}`, userOf(data));
  return json(200, { changed: ops.length, counts });
}
