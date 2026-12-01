/** POST /api/login { name, password } → imposta il cookie di sessione con il nome (registrato su ogni modifica). */
import type { Env } from './_env';
import { COOKIE, SESSION_DAYS, cleanName, json, makeSession, samePassword } from './_auth';

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.APP_PASSWORD) return json(503, { error: 'not-configured', message: 'Password di accesso non ancora impostata.' });
  const { name, password } = (await request.json().catch(() => ({}))) as { name?: unknown; password?: unknown };
  const who = cleanName(name);
  if (!who) return json(400, { error: 'name', message: 'Scrivi il tuo nome: serve a sapere chi fa ogni modifica.' });
  if (typeof password !== 'string' || !(await samePassword(password, env.APP_PASSWORD))) {
    // Rallenta i tentativi a raffica.
    await new Promise((r) => setTimeout(r, 1000));
    return json(401, { error: 'wrong-password', message: 'Password errata.' });
  }
  const cookie = `${COOKIE}=${await makeSession(env, who)}; Max-Age=${SESSION_DAYS * 86400}; Path=/; HttpOnly; Secure; SameSite=Lax`;
  return json(200, { ok: true, user: who }, { 'set-cookie': cookie });
};
