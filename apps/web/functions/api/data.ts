/**
 * Dati condivisi dell'app, come elenco di record chiave → JSON.
 *
 * GET  /api/data?since=<ms>  → record modificati dopo `since` (anche i cancellati, con v = null), con chi li ha
 *                              scritti (`by`), `now` e il nome di chi è collegato (`user`).
 * POST /api/data  { ops: [{ k, v }] }  → scrive i record (v = null cancella). Ultima scrittura vince, record per record.
 * Senza la password admin non si possono scrivere turni suggeriti (rigenerare il calendario) né assenze
 * di un mese dopo la scadenza, né bloccare/sbloccare un mese (lock:YYYY-MM) o cambiare il calendario di un mese bloccato:
 * risposta 403 { error: 'admin' }.
 * Segnalazioni (fb:<id>): chiunque le crea, modifica o cancella finché sono aperte; cambiare stato o nota,
 * o toccare una segnalazione chiusa, richiede l'admin.
 * Ogni scrittura finisce anche nella cronologia (kv_log), con il nome del login (who), da cui si ripristina una versione
 * precedente (vedi history.ts).
 */
import type { Env } from './_env';
import { absenceDeadline, todayRome, validAdmin } from './_auth';

type Ctx = Parameters<PagesFunction<Env>>[0];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const MAX_OPS = 2000;
const MAX_VALUE = 20_000;

/** Nome di chi è collegato, messo dal middleware. */
export const userOf = (data: Record<string, unknown>) => (typeof data.user === 'string' ? data.user : null);

export async function onRequestGet({ request, env, data }: Ctx) {
  const since = Number(new URL(request.url).searchParams.get('since') ?? 0) || 0;
  const now = Date.now();
  const { results } = await env.DB.prepare('SELECT k, v, t, by FROM kv WHERE t > ?1')
    .bind(since)
    .all<{ k: string; v: string | null; t: number; by: string | null }>();
  return json({ now, user: userOf(data), rows: results });
}

export async function onRequestPost({ request, env, data }: Ctx) {
  let body: { ops?: { k: unknown; v: unknown }[] };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad-json' }, 400);
  }
  const ops = body.ops ?? [];
  if (!Array.isArray(ops) || ops.length > MAX_OPS) return json({ error: 'bad-ops' }, 400);
  for (const op of ops) {
    if (typeof op.k !== 'string' || op.k.length > 300) return json({ error: 'bad-key' }, 400);
    if (op.v !== null && (typeof op.v !== 'string' || op.v.length > MAX_VALUE)) return json({ error: 'bad-value' }, 400);
  }
  if (!(await validAdmin(request, env))) {
    const blocked = await adminOnly(env, ops as { k: string; v: string | null }[]);
    if (blocked) return json({ error: 'admin', message: blocked }, 403);
  }
  const now = Date.now();
  await writeOps(env, ops as { k: string; v: string | null }[], now, null, userOf(data));
  return json({ now });
}

/** Motivo per cui le scritture richiedono la password admin, o null se non serve. */
async function adminOnly(env: Env, ops: { k: string; v: string | null }[]): Promise<string | null> {
  const today = todayRome();
  const months = new Set<string>();
  for (const { k, v } of ops) {
    if (k.startsWith('lock:')) return 'Bloccare o sbloccare i turni richiede la password admin.';
    if (k.startsWith('gen:')) return 'Generare il calendario richiede la password admin.';
    if (k.startsWith('cell:') || k.startsWith('ruota:')) months.add(k.slice(k.indexOf(':') + 1, k.indexOf(':') + 8));
    if (k.startsWith('absence:') && today > absenceDeadline(k.slice(k.indexOf('|') + 1, k.indexOf('|') + 8))) {
      return 'Scadenza delle indisponibilità passata: serve la password admin.';
    }
    if (k.startsWith('cell:') && v && (JSON.parse(v) as { source?: string }).source === 'suggested') {
      return 'Generare il calendario richiede la password admin.';
    }
  }
  const fbBlocked = await feedbackAdminOnly(env, ops.filter((o) => o.k.startsWith('fb:')));
  if (fbBlocked) return fbBlocked;
  if (months.size) {
    const keys = [...months].map((m) => `lock:${m}`);
    const { results } = await env.DB.prepare(`SELECT k FROM kv WHERE v IS NOT NULL AND k IN (${keys.map((_, i) => `?${i + 1}`).join(',')})`)
      .bind(...keys)
      .all<{ k: string }>();
    if (results.length) return 'I turni del mese sono bloccati: solo un admin può sbloccarli.';
  }
  return null;
}

type Fb = { status?: string; reply?: string } | null;

async function feedbackAdminOnly(env: Env, ops: { k: string; v: string | null }[]): Promise<string | null> {
  if (!ops.length) return null;
  if (ops.length > 50) return 'Modificare molte segnalazioni insieme richiede la password admin.';
  const { results } = await env.DB.prepare(`SELECT k, v FROM kv WHERE k IN (${ops.map((_, i) => `?${i + 1}`).join(',')})`)
    .bind(...ops.map((o) => o.k))
    .all<{ k: string; v: string | null }>();
  const old = new Map(results.map((r) => [r.k, r.v]));
  const parse = (v: string | null | undefined): Fb => (v ? (JSON.parse(v) as Fb) : null);
  const state = (f: Fb) => `${f?.status ?? 'open'}|${f?.reply ?? ''}`;
  for (const { k, v } of ops) {
    const before = parse(old.get(k));
    const after = parse(v);
    if (before && (before.status ?? 'open') !== 'open') return 'La segnalazione è chiusa: solo un admin può modificarla o cancellarla.';
    if (after && state(after) !== state(before)) return 'Cambiare lo stato di una segnalazione richiede la password admin.';
  }
  return null;
}

/** Scrive i record in kv e nella cronologia, a blocchi (D1 limita le istruzioni per batch), più il riassunto per la lista. */
export async function writeOps(env: Env, ops: { k: string; v: string | null }[], now: number, note: string | null, who: string | null) {
  const put = env.DB.prepare('INSERT INTO kv (k, v, t, by) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (k) DO UPDATE SET v = excluded.v, t = excluded.t, by = excluded.by');
  const log = env.DB.prepare('INSERT INTO kv_log (k, v, t, note, who) VALUES (?1, ?2, ?3, ?4, ?5)');
  for (let i = 0; i < ops.length; i += 50) {
    const chunk = ops.slice(i, i + 50);
    await env.DB.batch(chunk.flatMap((op) => [put.bind(op.k, op.v, now, who), log.bind(op.k, op.v, now, note, who)]));
  }
  const sum = env.DB.prepare('INSERT INTO kv_sessions (t, kind, scope, n, del, sugg, dates, who, note, vals) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)');
  const rows = summarize(ops).map((s) => sum.bind(now, s.kind, s.scope, s.n, s.del, s.sugg, s.dates, who, note, s.vals));
  for (let i = 0; i < rows.length; i += 50) await env.DB.batch(rows.slice(i, i + 50));
}

/**
 * Riassunto delle scritture per tipo e ambito, come lo mostra la cronologia (vedi history.ts e migrations/0004_sessions.sql):
 * cell:YYYY-MM:data|posto → mese + data; ruota:data → mese + data; absence:persona|data → persona + data;
 * enrollment:persona|... → persona; gen:YYYY-MM|ms → mese; fbvote:id|nome → id; il resto → la chiave senza tipo.
 */
export function summarize(ops: { k: string; v: string | null }[]) {
  const groups = new Map<string, { kind: string; scope: string; n: number; del: number; sugg: number; d: Set<string>; v: string[] }>();
  const before = (s: string, c: string) => (s.includes(c) ? s.slice(0, s.indexOf(c)) : '');
  for (const { k, v } of ops) {
    const kind = before(k, ':');
    const rest = k.slice(k.indexOf(':') + 1);
    const scope = ['cell', 'ruota', 'gen'].includes(kind) ? rest.slice(0, 7) : ['absence', 'enrollment', 'fbvote'].includes(kind) ? before(rest, '|') : rest;
    const d = kind === 'cell' ? rest.slice(8, 18) : kind === 'ruota' ? rest : kind === 'absence' ? rest.slice(rest.indexOf('|') + 1) : null;
    const key = `${kind}\u0000${scope}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { kind, scope, n: 0, del: 0, sugg: 0, d: new Set(), v: [] }));
    g.n++;
    if (v === null) g.del++;
    else if (v.includes('"source":"suggested"')) g.sugg++;
    if (d !== null) g.d.add(d);
    if (kind === 'gen' && v !== null) g.v.push(v);
  }
  return [...groups.values()].map((g) => ({
    kind: g.kind,
    scope: g.scope,
    n: g.n,
    del: g.del,
    sugg: g.sugg,
    dates: g.d.size ? [...g.d].join(',') : null,
    vals: g.kind === 'gen' && g.v.length ? g.v.join('\u001e') : null,
  }));
}
