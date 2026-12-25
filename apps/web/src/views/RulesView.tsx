import { useMemo, useState } from 'react';
import {
  ABSENCE_BLOCKS,
  ABSENCE_INFO,
  ABSENCE_LIMITS,
  MAX_WEEKENDS,
  NIGHT_CYCLE,
  NIGHTS_2027_FROM,
  NIGHTS_2027_TO,
  daysOfMonth,
  festiviBetween,
  isWeekend,
  nightPlan,
  weekday,
  OPTIONAL_WARDS,
  SUPER_FESTIVI,
  COLUMNS,
  COST,
  RUNS,
  SLOT_INFO,
  WEIGHTS,
  addDays,
  buildDemand,
  yearCanCover,
  type AbsenceKind,
  type Fascia,
  type NightWho,
  type Position,
  type SlotCode,
  type Year,
} from '@medtools/engine';
import { YEAR_LABEL, academicYearFor } from '../store';
import { dayLabel, shortDate, type ViewProps } from '../format';
import { HEADERS, type HeadNode } from '../calendarHeaders';

/**
 * Una settimana tipo (lunedì → domenica) con il primo weekend del ciclo delle notti: fino a dicembre 2026,
 * e da gennaio ad aprile 2027 (notti di mar/gio e venerdì del IV anno).
 */
const weekOf = (month: string) =>
  Array.from({ length: 7 }, (_, i) => addDays(in2027(month) ? '2027-01-25' : '2026-11-02', i));
/** Il mese è nel periodo gennaio–aprile 2027. */
const in2027 = (month: string) => month >= NIGHTS_2027_FROM.slice(0, 7) && month <= NIGHTS_2027_TO.slice(0, 7);

/** Chi copre un posto di notte, come chip. */
function nightChip(w: NightWho) {
  if (w === 'R')
    return (
      <span key={w} className="chip ruota">
        Ruota comune
      </span>
    );
  return (
    <span key={w} className={`chip y${w}`}>
      {YEAR_LABEL[w]}
    </span>
  );
}

/** Nome di ogni colonna del calendario, dalle intestazioni (es. "PS · Mattina · Alti"). */
function leafPaths(nodes: HeadNode[], prefix: string[] = []): string[] {
  return nodes.flatMap((n) => {
    const path = n.label ? [...prefix, n.label] : prefix;
    return n.children ? leafPaths(n.children, path) : [path.join(' · ')];
  });
}
const COLUMN_LABELS = leafPaths(HEADERS);

const FASCIA: Record<Fascia, string> = { M: 'mattina', P: 'pomeriggio', N: 'notte' };
const ALL_SLOTS = Object.keys(SLOT_INFO) as SlotCode[];

function notes(pos: Position): string[] {
  // Posti compilati solo a mano: il motore non li riempie.
  if (pos.manualOnly) {
    if (pos.slot === 'BAMBI') return ['a mano, solo interessati', 'fuori bilanciamento'];
    if (pos.slot === 'PS_LUNGO') return ['a mano, 12–18', 'conta nel totale'];
    if (OPTIONAL_WARDS.includes(pos.slot)) return ['a mano, tutto il giorno', 'fuori bilanciamento'];
    return ['a mano'];
  }
  const out: string[] = [];
  if (pos.alsoSlots.length) out.push('12h');
  if (pos.planBlock) out.push(pos.slot === 'OBI_M' ? 'weekend OBI: anche dom' : 'inizio blocco');
  else if (pos.slot === 'PS_NOTTE' && pos.blockAhead) out.push('→ dom alti 12h');
  else if (pos.slot === 'PS_ALTI_M' && pos.blockAhead) out.push('→ notte di dom');
  if (pos.prevDaySlot?.startsWith('PEDU') || pos.prevDaySlot === 'OBI_M') out.push('come sabato');
  else if (pos.prevDaySlot === 'PS_NOTTE') out.push('chi ha fatto la notte di ven');
  else if (pos.slot === 'PS_NOTTE' && pos.prevDaySlot) out.push('chi ha fatto gli alti sab');
  else if (pos.prevDaySlot) out.push('scambio col sabato');
  if (pos.notPrevDay) out.push('≠ sabato');
  if (pos.lastPass) out.push('scelto per ultimo, se libero; altrimenti ruota comune');
  else if (pos.ruotaFallback && pos.years.length) out.push('se nessuno: ruota comune');
  return out;
}

export function RulesView({ data, month }: ViewProps) {
  const [vPresent, setVPresent] = useState(true);
  const ay = academicYearFor(data, month);
  const WEEK = useMemo(() => weekOf(month), [month]);
  const from2027 = in2027(month);
  const week = useMemo(
    () => WEEK.map((date) => buildDemand(date, { vPresent })),
    [WEEK, vPresent],
  );

  return (
    <section className="rules">
      <div className="toolbar">
        <h2>Regole</h2>
      </div>
      <p className="hint">
        Le regole che il motore segue quando premi <b>Genera suggerimenti</b>. Le tabelle (chi copre ogni posto, vincoli, indisponibilità,
        pesi e numero di tentativi) sono lette direttamente dal codice del motore, quindi sono sempre aggiornate.
      </p>

      <h3>Chi copre ogni posto (settimana tipo)</h3>
      <div className="toolbar">
        <p className="hint">
          Le regole seguono l'<b>anno di corso</b>, non le persone. Il colore dice quale anno copre il posto. Le notti del weekend
          seguono un ciclo di 4 weekend (vedi sotto): qui c'è il primo del ciclo.{' '}
          {from2027
            ? 'Regole di gennaio–aprile 2027: due venerdì ogni quattro la notte è del IV anno (vedi sotto).'
            : 'Regole normali: per quelle di gennaio–aprile 2027 scegli uno di quei mesi.'}
        </p>
        <div className="seg" role="group" aria-label="Periodo dell'anno">
          <button className={vPresent ? 'active' : ''} onClick={() => setVPresent(true)}>
            Con il V anno
          </button>
          <button className={!vPresent ? 'active' : ''} onClick={() => setVPresent(false)}>
            Dopo il {shortDate(ay.vLastDay)}
          </button>
        </div>
      </div>
      {!vPresent && (
        <p className="hint">
          Il V anno finisce il {shortDate(ay.vLastDay)} incluso: dal giorno dopo i suoi posti passano a IV e III anno (l'OBI solo al IV).
        </p>
      )}
      <div className="table-wrap">
        <table className="rules-week">
          <thead>
            <tr>
              <th className="sticky">Posto</th>
              {WEEK.map((d, j) => (
                <th key={d} className={j >= 5 ? 'weekend' : ''}>
                  <span className="dow">{dayLabel(d).dow}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COLUMNS.map((col, i) => (
              <tr key={`${col.slot}#${col.idx}`}>
                <th className="sticky name">{COLUMN_LABELS[i]}</th>
                {week.map((day, j) => {
                  const pos = day.find((p) => p.slot === col.slot && p.idx === col.idx);
                  const mirror = day.find((p) => p.idx === col.idx && p.alsoSlots.includes(col.slot));
                  const weekend = j >= 5 ? ' weekend' : '';
                  if (!pos)
                    return (
                      <td key={j} className={`rule-cell${mirror ? '' : ' none'}${weekend}`}>
                        {mirror ? <span className="muted">↑ stessa persona (12h)</span> : '—'}
                      </td>
                    );
                  return (
                    <td key={j} className={`rule-cell${weekend}`}>
                      {!pos.years.length && <span className="chip ruota">Ruota comune</span>}
                      {pos.years.map((y) => (
                        <span key={y} className={`chip y${y}`}>
                          {YEAR_LABEL[y]}
                        </span>
                      ))}
                      {notes(pos).map((n) => (
                        <small key={n} className="note">
                          {n}
                        </small>
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="rules-list">
        <li>
          <b>12h</b>: nel weekend la stessa persona copre mattina e pomeriggio (PS alti del V anno, PS del III anno, OBI, Ped Urg).
        </li>
        <li>
          <b>Blocco Ped Urg</b> del IV anno: la stessa persona da venerdì pomeriggio a lunedì mattina (ven P, sab 12h, dom 12h, lun M). Se non
          è disponibile in uno dei giorni, il blocco si spezza invece di lasciare il posto scoperto.
        </li>
        <li>
          <b>III anno nel weekend</b>: uno agli alti e uno ai verdi, 12h ciascuno; la domenica si scambiano (preferenza: se uno non c'è, va un
          altro III anno).
        </li>
        <li>
          <b>V anno in PS</b>: dal lunedì al venerdì, mattina e pomeriggio, uno agli <b>alti</b> e uno <b>autonomo</b> (conta nel
          bilanciamento); nel weekend l'autonomo non c'è. Il venerdì mattina tre V anno (due agli alti e uno autonomo); il venerdì pomeriggio uno agli alti (con un IV) e
          uno autonomo; i verdi al III.
        </li>
        <li>
          <b>Weekend del V anno</b>: chi fa la <b>notte di venerdì</b> fa la <b>domenica gli alti 12h</b>; chi fa gli <b>alti 12h il sabato</b>{' '}
          fa la <b>notte di domenica</b> (tranne nei weekend IV + ruota comune, dove la notte non è del V anno); la notte di sabato ruota tra i V anno. Sono preferenze forti: se la persona non è disponibile, il
          posto va a un altro V anno. La domenica agli alti c'è sempre una persona diversa dal sabato.
        </li>
        <li>
          <b>Al massimo {MAX_WEEKENDS[5]} weekend al mese</b> per ogni V anno: anche una sola giornata (per esempio un sabato) conta come
          weekend. È una preferenza forte: nei mesi con 5 weekend, con 14 V anno, qualcuno può arrivare a 3 (avviso nel calendario).
        </li>
        <li>
          <b>OBI del weekend</b>: la stessa persona sabato e domenica (12h), poi smonto il lunedì. I weekend di OBI ruotano tra i V anno: va
          prima a chi ne ha fatti meno nell'anno.
        </li>
        <li>
          <b>Notti in PS</b>, due posti. Di norma: lunedì, mercoledì e venerdì <b>V anno + ruota comune</b>; martedì e
          giovedì <b>V + IV anno</b>. <b>Da gennaio ad aprile 2027</b> (meno V anno; da maggio di nuovo come prima): martedì e giovedì <b>due IV anno</b>: il secondo il motore lo
          sceglie <b>per ultimo</b>, dopo tutti gli altri posti del mese, solo tra i IV liberi quel giorno e il giorno dopo e senza altre notti
          nella settimana; se non c'è nessuno (assenze, pochi IV) mette la <b>ruota comune</b>; lunedì e mercoledì come prima; il{' '}
          <b>venerdì</b> a settimane alterne: prima dei weekend 2 e 4 del ciclo (IV + ruota comune e V + ruota comune){' '}
          <b>IV anno + ruota comune</b>, negli altri V anno + ruota comune. Quando il venerdì è del IV, la domenica gli alti 12h vanno a un V
          anno qualsiasi (senza collegamento con la notte di venerdì).
          <br />
          Nel weekend (sabato e domenica notte) un ciclo di {NIGHT_CYCLE.length} weekend che continua da un mese all'altro, senza
          ripartire: {NIGHT_CYCLE.map((p) => p.map((w) => (w === 'R' ? 'ruota comune' : YEAR_LABEL[w as Year])).join(' + ')).join(' → ')} → di
          nuovo dall'inizio. La domenica va con il suo sabato. I weekend del mese scelto, con la notte del venerdì prima:
          <table className="rules-small">
            <thead>
              <tr>
                <th>Weekend</th>
                <th>Venerdì notte</th>
                <th>Sabato e domenica notte</th>
              </tr>
            </thead>
            <tbody>
              {daysOfMonth(month)
                .filter((d) => weekday(d) === 6)
                .map((sat) => (
                <tr key={sat}>
                  <td>{shortDate(sat)}</td>
                  <td>{nightPlan(addDays(sat, -1)).map(nightChip)}</td>
                  <td>{nightPlan(sat).map(nightChip)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <b>Super festivi</b> ({SUPER_FESTIVI.map((d) => d.split('-').reverse().join('/')).join(', ')}): la notte solo <b>V + IV anno</b>,
          senza ruota comune. Le notti sono bilanciate dentro ogni anno di corso; il nome della ruota comune si scrive nella cella. Uno
          specializzando messo a mano al posto della ruota conta come una notte, e valgono per lui le regole per tutti (smonto compreso). Se
          nessuno dell'anno previsto è disponibile, dal lunedì al venerdì va la ruota comune.
        </li>
        <li>
          <b>Turni che copre</b>: nella scheda Persone, per ogni periodo di attività, le caselle indicano le tipologie (PS giorno, Notte
          PS, OBI, Ped Urg, Ambulatorio) che la persona copre; di default tutte. Il motore assegna solo quelle (a mano resta possibile,
          con un avviso) e bilancia la persona con il suo anno solo su quelle, non sul totale, sui weekend e sui festivi.
        </li>
        <li>
          <b>Reparti facoltativi</b> (Ortopedia, Radiologia, Anestesia, Chirurgia), dal lunedì al venerdì, tutto il giorno: V o IV anno, a
          mano. Il motore non li riempie e non entrano nel bilanciamento né nel totale; chi è in reparto quel giorno non riceve altri turni.
        </li>
        <li>
          <b>PS turno lungo</b> (dalle <b>12 alle 18</b>): facoltativo, <b>dal lunedì al venerdì</b> (non nei festivi), <b>V o IV anno</b>. Il motore non lo riempie: si
          compila a mano. Copre sia la mattina sia il pomeriggio, quindi chi ha segnato "no M" o "no P" (o solo notte) risulta non
          disponibile, e un altro turno di mattina o di pomeriggio lo stesso giorno è un errore. Se viene svolto conta come un turno: ha la
          sua colonna in Panoramica, entra nel totale e quindi nel bilanciamento (chi lo fa riceve un po' meno altri turni).
        </li>
        <li>
          <b>Bambi</b> è facoltativo: si assegna a mano, solo a chi è interessato, e non entra nel bilanciamento.
        </li>
      </ul>

      <h3>Festivi</h3>
      <p className="hint">
        Festivi nazionali italiani (con Pasqua e Pasquetta calcolate ogni anno e San Francesco il 4 ottobre, festa nazionale dal 2026), più il{' '}
        <b>31 dicembre</b>. Il santo patrono non c'è; il 24 dicembre resta un giorno feriale (di notte è un super festivo).
      </p>
      <ul className="rules-list">
        <li>
          Un festivo <b>dal lunedì al venerdì</b> segue lo <b>schema del sabato</b>: PS alti V anno 12h + III anno 12h, verdi III anno 12h,
          OBI V anno 12h, Ped Urg un IV anno 12h. Niente autonomo, ambulatorio, Ped Urg del III anno né reparti facoltativi. La{' '}
          <b>notte</b> resta quella del giorno della settimana (super festivi: V + IV).
        </li>
        <li>
          <b>Smonto il giorno dopo</b> per chi fa 12h nel festivo (preferenza, come lo smonto dopo il weekend; avviso nel calendario).
        </li>
        <li>
          Il festivo <b>non continua il weekend</b>: se è attaccato a un weekend (venerdì o lunedì), di giorno lo coprono <b>persone diverse</b>{' '}
          da quelle del weekend (preferenza forte, avviso nel calendario). Il blocco Ped Urg parte dal sabato se il venerdì è festivo e finisce
          la domenica se il lunedì è festivo.
        </li>
        <li>
          I giorni festivi lavorati si <b>bilanciano a parte</b> (non si sommano ai giorni di weekend e non contano nel tetto di weekend), con lo
          storico dell'anno. In Panoramica c'è la colonna <b>Festivi (lun–ven)</b>; i festivi di sabato o domenica sono già weekend.
        </li>
      </ul>
      <table className="rules-small">
        <thead>
          <tr>
            <th>Data</th>
            <th>Festivo</th>
            <th>Come si lavora</th>
          </tr>
        </thead>
        <tbody>
          {festiviBetween(ay.start, ay.end).map(({ date, name }) => (
            <tr key={date}>
              <td>
                {dayLabel(date).dow} {shortDate(date)}
              </td>
              <td>{name}</td>
              <td>{isWeekend(date) ? 'già weekend' : 'schema del sabato, 12h'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Chi non può coprire cosa</h3>
      <ul className="rules-list">
        {([5, 4, 3] as Year[]).map((y) => {
          const no = ALL_SLOTS.filter((s) => !yearCanCover(y, s));
          return (
            <li key={y}>
              <span className={`chip y${y}`}>{YEAR_LABEL[y]} anno</span>{' '}
              {no.length ? `mai: ${no.map((s) => SLOT_INFO[s].label).join(', ')}` : 'nessuna restrizione'}
            </li>
          );
        })}
        <li>
          <span className="chip ruota">Ruota comune</span> solo notti in PS: nel secondo posto dove la regola la prevede (lun, mer, ven e i
          weekend del ciclo con la ruota comune; da gennaio ad aprile 2027 anche mar e gio, quando non c'è un secondo IV anno libero), oppure come ripiego dal lunedì al venerdì quando nessuno dell'anno previsto è disponibile. Mai nei super festivi. Non
          entra nel bilanciamento né nella panoramica.
        </li>
      </ul>

      <h3>Regole per tutti</h3>
      <ul className="rules-list">
        <li>Un solo turno al giorno (tranne i 12h del weekend, che valgono come mattina + pomeriggio).</li>
        <li>
          Chi fa la <b>notte</b> non lavora né il giorno stesso né il giorno dopo.
        </li>
        <li>
          <b>Al massimo una notte a settimana</b> (da lunedì a domenica) per persona, salvo necessità: è una preferenza forte, che cede solo
          per non lasciare un posto scoperto (avviso nel calendario).
        </li>
        <li>
          <b>Smonto dopo il weekend</b>, dove possibile: chi lavora in PS o in OBI sabato e domenica non lavora il lunedì; chi fa Ped Urg 12h
          sabato e domenica non lavora il martedì. Chi lavora un solo giorno del weekend non ha smonto. Chi fa 12h in un <b>festivo</b>
          infrasettimanale non lavora il giorno dopo.
        </li>
        <li>
          <b>Un weekend a tutti</b>: i posti del weekend vanno prima a chi nel mese non ha ancora lavorato un weekend, se è disponibile, anche
          al posto di chi sarebbe collegato al giorno prima (per esempio lo scambio del III anno la domenica). È una preferenza.
        </li>
        <li>Un V anno che fa 12h il sabato può fare la notte della domenica.</li>
        <li>Nessuno riceve turni nei giorni in cui non è attivo (prima dell'ingresso o dopo l'uscita).</li>
        <li>
          I turni scritti a mano non vengono mai toccati dal motore e <b>contano nel bilanciamento</b> (tranne Bambi e reparti facoltativi). Il
          motore ne tiene conto anche per le regole sopra: per esempio chi è inserito a mano di notte ha lo smonto il giorno dopo.
        </li>
        <li>
          In ogni cella si può mettere a mano chiunque, anche di un altro anno (sostituzioni), oppure scrivere un nome con "Altro nome…".
          Se il nome è nella scheda Persone il turno conta come gli altri; altrimenti resta solo il nome, senza conteggi né controlli.
        </li>
      </ul>

      <h3>Indisponibilità</h3>
      <table className="rules-small">
        <thead>
          <tr>
            <th>Sigla</th>
            <th>Significato</th>
            <th>Fasce escluse</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(ABSENCE_INFO) as AbsenceKind[]).map((k) => (
            <tr key={k}>
              <td>
                <span className={`abs-tag ${k}`}>{ABSENCE_INFO[k].short}</span>
              </td>
              <td>{ABSENCE_INFO[k].label}</td>
              <td>{ABSENCE_BLOCKS[k].map((f) => FASCIA[f]).join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Si comunicano <b>entro il {ABSENCE_LIMITS.deadlineDay} del mese precedente</b>. Al massimo <b>{ABSENCE_LIMITS.weekendX} giorni di X nel
        weekend</b> (2 sabati e 2 domeniche, cioè 2 weekend) e <b>{ABSENCE_LIMITS.weekdayX} X nei giorni feriali</b> per persona nel mese (ferie e indisponibilità parziali non
        contano): oltre il limite la scheda Disponibilità dà un avviso. Dopo la scadenza le indisponibilità del mese si cambiano solo con la
        <b> password admin</b>, che serve anche per generare o togliere i suggerimenti del calendario.
      </p>
      <p className="hint">
        Gli <b>esami</b> (scheda Impostazioni) rendono indisponibile un intero anno di corso per tutto il giorno o solo per la notte.
      </p>

      <h3>Come sceglie il motore</h3>
      <ol className="rules-list">
        <li>
          <b>Blocchi per primi.</b> Per ogni venerdì del mese sceglie chi fa il blocco Ped Urg, e per ogni sabato chi fa l'OBI del weekend:
          prima chi ne ha fatti meno nell'anno, poi chi è disponibile in tutti i giorni del blocco e ha meno turni. Così nei giorni feriali
          sa già chi ha il blocco e gli dà meno Ped Urg.
        </li>
        <li>
          <b>Poi giorno per giorno.</b> Prima i posti che continuano un blocco o lo scambio del III anno, poi quelli con meno persone possibili
          (per non bruciare chi è raro).
        </li>
        <li>
          <b>Per ogni posto</b> considera solo chi rispetta tutte le regole sopra, e tra questi sceglie chi ha il <b>punteggio più basso</b>:
          <table className="rules-small">
            <tbody>
              <tr>
                <td>+{WEIGHTS.family}</td>
                <td>per ogni turno dello stesso tipo già fatto (PS alti, autonomo, verdi, notti, OBI, Ped Urg, Amb; non Bambi né reparti)</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.total}</td>
                <td>per ogni turno fatto in totale</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.night}</td>
                <td>in più per ogni notte già fatta (solo per i posti di notte): le notti si bilanciano più degli altri turni</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.weekend}</td>
                <td>per ogni giorno di weekend già lavorato (solo per i posti di sabato e domenica)</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.weekendRest}</td>
                <td>se il posto farebbe saltare lo smonto dopo il weekend o dopo il festivo</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.festivo}</td>
                <td>per ogni giorno festivo infrasettimanale già lavorato (solo per i posti dei festivi)</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.festivoWeekend}</td>
                <td>se la persona lavora di giorno sia nel festivo sia nel weekend attaccato (venerdì o lunedì festivo)</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.weekendCap}</td>
                <td>se il posto porta un V anno oltre {MAX_WEEKENDS[5]} weekend nel mese (contando anche i giorni collegati, es. notte di venerdì → domenica)</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.weekNights}</td>
                <td>per ogni notte in più nella stessa settimana (lun–dom), anche quella collegata (alti del sabato → notte di domenica)</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.weekendShare}</td>
                <td>per un posto di weekend a chi nel mese ha già lavorato un altro weekend</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.linkBreak}</td>
                <td>a chi è ancora senza weekend, quando prende il posto della persona collegata al giorno prima</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.blockMissing}</td>
                <td>per ogni giorno collegato (blocco Ped Urg, OBI e PS del weekend) in cui la persona non è disponibile</td>
              </tr>
              <tr>
                <td>+{WEIGHTS.blocks}</td>
                <td>per ogni blocco Ped Urg o weekend di OBI già fatto (solo nella scelta di chi fa il blocco)</td>
              </tr>
              <tr>
                <td>+0–1,5</td>
                <td>una piccola quota casuale, per rompere i pareggi</td>
              </tr>
            </tbody>
          </table>
        </li>
        <li>
          <b>{RUNS} tentativi</b> con pareggi rotti in modo diverso; vince il calendario con il <b>costo</b> più basso:
          <table className="rules-small">
            <tbody>
              <tr>
                <td>{COST.hole}</td>
                <td>per ogni posto scoperto</td>
              </tr>
              <tr>
                <td>{COST.ivSecondNight}</td>
                <td>per ogni notte di martedì o giovedì (gennaio–aprile 2027) con la ruota comune al posto del secondo IV anno</td>
              </tr>
              <tr>
                <td>{COST.brokenLink}</td>
                <td>per ogni blocco o collegamento spezzato (Ped Urg, OBI e PS del weekend, scambio del III anno)</td>
              </tr>
              <tr>
                <td>{COST.weekendRest}</td>
                <td>per ogni smonto dopo il weekend o dopo il festivo non rispettato</td>
              </tr>
              <tr>
                <td>{COST.festivoWeekend}</td>
                <td>per ogni turno di giorno nel festivo dato a chi lavora di giorno nel weekend attaccato</td>
              </tr>
              <tr>
                <td>{COST.weekendCap}</td>
                <td>per ogni weekend oltre il tetto mensile, per persona</td>
              </tr>
              <tr>
                <td>{COST.noWeekend}</td>
                <td>per ogni persona disponibile nel weekend che resta senza weekend nel mese</td>
              </tr>
              <tr>
                <td>{COST.weekNights}</td>
                <td>per ogni notte oltre la prima nella stessa settimana, per persona</td>
              </tr>
              <tr>
                <td>
                  ×{COST.spreadTotal} / ×{COST.spreadWeekend} / ×{COST.spreadFestivi} / ×{COST.spreadFamily}
                </td>
                <td>squilibrio dentro ogni anno di corso (varianza) su turni totali, giorni di weekend, giorni festivi e ogni tipo di turno</td>
              </tr>
              <tr>
                <td>×{COST.spreadNight}</td>
                <td>squilibrio in più sulle notti, dentro ogni anno di corso</td>
              </tr>
            </tbody>
          </table>
          Per questo ogni clic su <b>Genera suggerimenti</b> può dare un calendario diverso ma ugualmente equilibrato.
        </li>
        <li>
          <b>Storico.</b> I conteggi partono dai mesi precedenti dello stesso anno di specializzazione (da novembre) e si azzerano a novembre.
          Un turno da 12h conta come due turni. Il totale esclude Bambi e i
          reparti facoltativi; la ruota comune non è conteggiata.
        </li>
        <li>
          <b>In proporzione ai giorni di presenza.</b> Chi entra a metà anno, o va via e poi rientra, non recupera i turni dei giorni in cui
          non c'era: per quei giorni il motore gli accredita la media del suo anno di corso, e da lì riprende al ritmo degli altri. Chi c'è
          metà mese fa circa metà turni. Vale per totale, tipi di turno, notti, weekend, festivi e blocchi. Contano solo le date{' '}
          <b>Dal/Al della scheda Persone</b>: <b>ferie e indisponibilità non riducono i turni</b>. In Panoramica si vede nella colonna{' '}
          <b>Totale · Proporz.</b>
        </li>
      </ol>
    </section>
  );
}
