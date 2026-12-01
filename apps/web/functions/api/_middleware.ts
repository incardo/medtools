/**
 * Controllo di accesso per tutte le API: serve una sessione valida (nome + password condivisa, vedi _auth.ts).
 * Il nome di chi è collegato passa alle funzioni in `ctx.data.user`.
 * Senza password configurata le API rispondono 503: meglio nessun dato che dati personali esposti.
 * In locale (`wrangler pages dev`) si può saltare il controllo con DEV_NO_AUTH=1 in `.dev.vars`.
 */
import type { Env } from './_env';
import { json, sessionUser } from './_auth';

const PUBLIC = new Set(['/api/login', '/api/logout']);

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { env, request } = ctx;
  if (PUBLIC.has(new URL(request.url).pathname)) return ctx.next();
  if (env.DEV_NO_AUTH === '1') {
    ctx.data.user = (await sessionUser(request, env)) ?? 'sviluppo';
    return ctx.next();
  }
  if (!env.APP_PASSWORD) {
    return json(503, { error: 'not-configured', message: 'Password di accesso non ancora impostata: i dati condivisi sono disattivati.' });
  }
  const user = await sessionUser(request, env);
  if (!user) return json(401, { error: 'login', message: 'Serve accedere con nome e password.' });
  ctx.data.user = user;
  return ctx.next();
};
