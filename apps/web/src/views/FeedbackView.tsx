import { loginName } from '../sync';
import { useMemo, useState } from 'react';
import type { Feedback, FeedbackKind, FeedbackStatus } from '../store';
import type { ViewProps } from '../format';
import { loadMe } from './MyShifts';

/** Nome con cui si firmano segnalazioni e "+1": solo in questo browser. */
const NAME_KEY = 'medtools:fbName';
function loadName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || loginName();
  } catch {
    return '';
  }
}
function saveName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // senza storage il nome vale finché la pagina resta aperta
  }
}

const AREAS = ['Generale', 'Calendario', 'Disponibilità', 'Persone', 'Panoramica', 'Regole', 'Impostazioni', 'Export Excel/PDF', 'Accesso'];
const KIND_LABEL: Record<FeedbackKind, string> = { bug: '🐞 Errore', idea: '💡 Suggerimento' };
const STATUS_LABEL: Record<FeedbackStatus, string> = { open: 'Aperta', done: '✓ Fatta', wontfix: 'Non si fa' };

type Filter = FeedbackStatus | 'all';

const norm = (s: string) => s.replace(/\|/g, ' ').trim().toLowerCase();
const when = (at: number) => new Date(at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const newFbId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function FeedbackView({ data, setData, admin, requireAdmin }: ViewProps) {
  const meName = data.people.find((p) => p.id === loadMe())?.name ?? '';
  const [name, setName] = useState(() => loadName() || meName);
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [area, setArea] = useState(AREAS[0]);
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [editing, setEditing] = useState<{ id: string; field: 'text' | 'reply'; value: string } | null>(null);

  const items = useMemo(() => Object.values(data.feedback ?? {}), [data.feedback]);
  const votes = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const k of Object.keys(data.feedbackVotes ?? {})) {
      const i = k.lastIndexOf('|');
      const id = k.slice(0, i);
      m.set(id, [...(m.get(id) ?? []), k.slice(i + 1)]);
    }
    return m;
  }, [data.feedbackVotes]);

  const count = (s: FeedbackStatus) => items.filter((f) => f.status === s).length;
  const shown = items
    .filter((f) => filter === 'all' || f.status === filter)
    .sort((a, b) => {
      // Aperte prima, poi le più votate e le più recenti; chiuse per data di chiusura.
      const rank = (f: Feedback) => (f.status === 'open' ? 0 : 1);
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (a.status === 'open') return (votes.get(b.id)?.length ?? 0) - (votes.get(a.id)?.length ?? 0) || b.at - a.at;
      return (b.closedAt ?? b.at) - (a.closedAt ?? a.at);
    });

  const me = norm(name);
  const put = (f: Feedback | null, id: string) =>
    setData((d) => {
      const feedback = { ...(d.feedback ?? {}) };
      if (f) feedback[id] = f;
      else delete feedback[id];
      return { ...d, feedback };
    });

  const submit = () => {
    if (!text.trim() || !name.trim()) return;
    saveName(name.trim());
    const id = newFbId();
    put({ id, kind, area, text: text.trim(), author: name.trim(), at: Date.now(), status: 'open' }, id);
    setText('');
    setFilter('open');
  };

  const toggleVote = (id: string) => {
    if (!me) {
      alert('Scrivi prima il tuo nome nel modulo qui sopra.');
      return;
    }
    saveName(name.trim());
    const key = `${id}|${me}`;
    setData((d) => {
      const fv = { ...(d.feedbackVotes ?? {}) };
      if (fv[key]) delete fv[key];
      else fv[key] = true;
      return { ...d, feedbackVotes: fv };
    });
  };

  const setStatus = async (f: Feedback, status: FeedbackStatus) => {
    if (!(await requireAdmin('Cambiare lo stato di una segnalazione richiede la password admin.'))) return;
    let reply = f.reply;
    if (status === 'wontfix') {
      const r = prompt('Perché non si fa? (lo vedranno tutti)', f.reply ?? '');
      if (r === null) return;
      reply = r.trim() || undefined;
    }
    put({ ...f, status, reply, closedAt: status === 'open' ? undefined : Date.now() }, f.id);
  };

  const remove = async (f: Feedback) => {
    if (f.status !== 'open' && !(await requireAdmin('Cancellare una segnalazione chiusa richiede la password admin.'))) return;
    if (!confirm('Cancellare questa segnalazione?')) return;
    put(null, f.id);
    setData((d) => ({
      ...d,
      feedbackVotes: Object.fromEntries(Object.entries(d.feedbackVotes ?? {}).filter(([k]) => !k.startsWith(`${f.id}|`))),
    }));
  };

  const saveEdit = (f: Feedback) => {
    if (!editing) return;
    const value = editing.value.trim();
    if (editing.field === 'text') {
      if (!value) return;
      put({ ...f, text: value, editedAt: Date.now() }, f.id);
    } else put({ ...f, reply: value || undefined }, f.id);
    setEditing(null);
  };

  return (
    <section className="fb">
      <div className="toolbar">
        <h2>Segnalazioni</h2>
      </div>

      <div className="fb-help">
        <strong>Come si usa</strong>
        <ul>
          <li>
            Hai trovato un <b>errore</b> o hai un'<b>idea</b> per migliorare MedTools? Scrivila qui: le segnalazioni le vedono tutti e
            vengono sistemate man mano.
          </li>
          <li>
            <b>Una segnalazione per ogni problema.</b> Scrivi cosa stavi facendo, cosa ti aspettavi e cosa è successo invece. Se riguarda un
            turno, indica giorno e posto (es. "sab 14/11, notte PS").
          </li>
          <li>
            Prima di scrivere guarda se c'è già: in quel caso premi <b>"+1 anche io"</b>, così si capisce cosa è più urgente.
          </li>
          <li>Finché è aperta puoi correggerla o cancellarla tu, da questo browser e con lo stesso nome.</li>
          <li>
            Quando viene implementata è segnata <b>✓ Fatta</b>, spesso con una nota su cosa è cambiato. Se non si può fare, è segnata{' '}
            <b>Non si fa</b> con il motivo.
          </li>
          <li>
            Questa scheda serve a migliorare lo strumento: per cambiare i turni del mese (scambi, assenze dell'ultimo minuto) continua a
            sentire chi gestisce il calendario.
          </li>
        </ul>
        {!admin && (
          <button className="link" onClick={() => requireAdmin('Per segnare le segnalazioni come fatte, rispondere o cancellarle serve la password admin.')}>
            Gestisci le segnalazioni (admin)
          </button>
        )}
      </div>

      <div className="fb-form">
        <div className="seg">
          {(Object.keys(KIND_LABEL) as FeedbackKind[]).map((k) => (
            <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <label>
          Riguarda{' '}
          <select value={area} onChange={(e) => setArea(e.target.value)}>
            {AREAS.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <textarea
          rows={4}
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          placeholder={kind === 'bug' ? 'Cosa non va? Cosa stavi facendo e cosa ti aspettavi?' : 'Cosa ti piacerebbe che lo strumento facesse?'}
        />
        <div className="fb-send">
          <label>
            Il tuo nome <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Nome" />
          </label>
          <button className="primary" disabled={!text.trim() || !name.trim()} onClick={submit}>
            Invia
          </button>
        </div>
      </div>

      <div className="seg fb-filter">
        {(['open', 'done', 'wontfix'] as FeedbackStatus[]).map((s) => (
          <button key={s} className={filter === s ? 'active' : ''} onClick={() => setFilter(s)}>
            {STATUS_LABEL[s]} ({count(s)})
          </button>
        ))}
        <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
          Tutte ({items.length})
        </button>
      </div>

      {shown.length === 0 && <p className="muted">Nessuna segnalazione {filter === 'all' ? '' : `"${STATUS_LABEL[filter as FeedbackStatus]}"`}.</p>}

      <ul className="fb-list">
        {shown.map((f) => {
          const v = votes.get(f.id) ?? [];
          const voted = !!me && v.includes(me);
          const mine = !!me && norm(f.author) === me;
          const canEdit = f.status === 'open' && (mine || admin);
          const isEditing = editing?.id === f.id;
          return (
            <li key={f.id} className={`fb-item ${f.status}`}>
              <div className="fb-head">
                <span className={`fb-status ${f.status}`}>{STATUS_LABEL[f.status]}</span>
                <span className="chip">{KIND_LABEL[f.kind]}</span>
                <span className="chip">{f.area}</span>
                <span className="fb-meta">
                  {f.author} · {when(f.at)}
                  {f.editedAt ? ' · modificata' : ''}
                </span>
              </div>

              {isEditing && editing.field === 'text' ? (
                <div className="fb-edit">
                  <textarea rows={4} maxLength={4000} value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} />
                  <div className="actions">
                    <button className="primary" onClick={() => saveEdit(f)}>
                      Salva
                    </button>
                    <button onClick={() => setEditing(null)}>Annulla</button>
                  </div>
                </div>
              ) : (
                <p className="fb-text">{f.text}</p>
              )}

              {isEditing && editing.field === 'reply' ? (
                <div className="fb-edit">
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={editing.value}
                    placeholder="Nota visibile a tutti: cosa è stato fatto, o perché no"
                    onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                  />
                  <div className="actions">
                    <button className="primary" onClick={() => saveEdit(f)}>
                      Salva nota
                    </button>
                    <button onClick={() => setEditing(null)}>Annulla</button>
                  </div>
                </div>
              ) : (
                f.reply && (
                  <p className="fb-reply">
                    <b>Risposta:</b> {f.reply}
                    {f.closedAt ? <span className="fb-meta"> · {when(f.closedAt)}</span> : null}
                  </p>
                )
              )}

              <div className="fb-actions">
                <button className={voted ? 'fb-vote active' : 'fb-vote'} onClick={() => toggleVote(f.id)} title={v.length ? `Anche: ${v.join(', ')}` : undefined}>
                  +1 anche io{v.length ? ` · ${v.length}` : ''}
                </button>
                {canEdit && !isEditing && (
                  <button className="link" onClick={() => setEditing({ id: f.id, field: 'text', value: f.text })}>
                    Modifica
                  </button>
                )}
                {(canEdit || admin) && (
                  <button className="link danger-link" onClick={() => remove(f)}>
                    Cancella
                  </button>
                )}
                {admin && (
                  <span className="fb-admin">
                    {f.status !== 'done' && (
                      <button className="primary" onClick={() => setStatus(f, 'done')}>
                        ✓ Fatta
                      </button>
                    )}
                    {f.status !== 'wontfix' && <button onClick={() => setStatus(f, 'wontfix')}>Non si fa</button>}
                    {f.status !== 'open' && <button onClick={() => setStatus(f, 'open')}>Riapri</button>}
                    {!isEditing && <button onClick={() => setEditing({ id: f.id, field: 'reply', value: f.reply ?? '' })}>{f.reply ? 'Modifica nota' : 'Aggiungi nota'}</button>}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
