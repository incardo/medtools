import type { Cell as XCell, Worksheet } from 'exceljs';
import { COLUMNS, EXTERNAL, RUOTA, daysOfMonth, ruotaCanCover, keyOf, type Position, type Roster, type SlotCode } from '@medtools/engine';
import type { AppData, Cell } from './store';
import { HEADER_DEPTH, headerRows } from './calendarHeaders';
import { calendarCell } from './exportExcel';
import { dayLabel, monthLabel } from './format';

/**
 * Import del file Excel esportato dal Calendario (foglio "Turni"), per riportare nell'app
 * le modifiche fatte fuori. Le colonne si riconoscono dalle intestazioni (reparto → fascia → posto),
 * non dalla posizione; i giorni dal numero nella colonna "Giorno".
 */

export const norm = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Intestazione di una colonna come testo unico: etichette diverse e non vuote, dall'alto in basso. */
const pathOf = (labels: string[]) =>
  labels
    .map(norm)
    .filter((l, i, a) => l && l !== a[i - 1])
    .join('|');

/** Etichette d'intestazione di ogni colonna di COLUMNS (stesso indice), dall'alto in basso. */
const LABELS: string[][] = (() => {
  const cells = headerRows().flat();
  return COLUMNS.map((_, j) =>
    Array.from(
      { length: HEADER_DEPTH },
      (_, r) => cells.find((h) => h.col <= j && j < h.col + h.colSpan && h.row <= r && r < h.row + h.rowSpan)?.label ?? '',
    ),
  );
})();
/** Intestazione attesa per ogni colonna di COLUMNS. */
const EXPECTED: string[] = LABELS.map(pathOf);

/** Nome leggibile di una colonna, es. "PS · Mattina · Alti (2°)". */
export function columnLabel(j: number): string {
  const p = LABELS[j].filter((l, i, a) => l && l !== a[i - 1]);
  const nth = EXPECTED.slice(0, j).filter((e) => e === EXPECTED[j]).length;
  return p.join(' · ') + (nth ? ` (${nth + 1}°)` : '');
}

/** Scritte che vogliono dire "nessuno": la cella è vuota. */
const EMPTY_WORDS = new Set(['nessuno', 'nessuna', '-', '--', '—', '–', '/', 'x']);
/** Nota "(dalle 12)": il turno lungo 12–18 scritto in un posto PS di giorno. */
const DALLE_12 = /\(\s*dalle\s*(ore\s*)?12([.:]00)?\s*\)/i;
const DAY_PS: SlotCode[] = ['PS_ALTI_M', 'PS_ALTI_P', 'PS_AUTO_M', 'PS_AUTO_P', 'PS_VERDI_M', 'PS_VERDI_P'];
const LUNGO = COLUMNS.findIndex((c) => c.slot === 'PS_LUNGO');
/** Testo di una cella senza note tra parentesi ("Carta (dalle 12)" → "Carta"); "nessuno" e simili → vuoto. */
export function cleanText(t: string): string {
  const s = t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  return EMPTY_WORDS.has(norm(s)) ? '' : s;
}

const text = (c: XCell): string => {
  try {
    return (c.text ?? '').toString().trim();
  } catch {
    return String(c.value ?? '').trim();
  }
};

export interface ParsedSheet {
  /** Titolo del foglio (riga 1), per controllare il mese. */
  title: string;
  /** Testo di ogni cella letta: data → indice di COLUMNS → testo. */
  values: Map<string, Map<number, string>>;
  /** Indici di COLUMNS trovati nel file. */
  found: number[];
  /** Intestazioni del file non riconosciute. */
  unknown: string[];
  /** Problemi di lettura (giorni non validi, mese diverso…). */
  problems: string[];
}

/** Legge il foglio dei turni. Lancia un errore se non è un export del Calendario. */
export async function parseWorkbook(file: File, month: string): Promise<ParsedSheet> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());

  // Foglio e cella "Giorno": prima nel foglio "Turni", poi in tutti gli altri.
  const sheets = [wb.getWorksheet('Turni'), ...wb.worksheets].filter((s): s is Worksheet => !!s);
  let ws: Worksheet | undefined;
  let r0 = 0;
  let dc = 0;
  search: for (const s of sheets)
    for (let r = 1; r <= 20; r++)
      for (let c = 1; c <= 10; c++)
        if (norm(text(s.getCell(r, c))) === 'giorno') {
          [ws, r0, dc] = [s, r, c];
          break search;
        }
  if (!ws) throw new Error('Nel file non trovo la tabella dei turni (manca l\'intestazione "Giorno"). Usa il file scaricato con "Esporta Excel".');

  const problems: string[] = [];
  const title = [1, 2, 3].map((r) => text(ws.getCell(r, 1))).find(Boolean) ?? '';
  if (title && !norm(title).includes(norm(monthLabel(month))))
    problems.push(`Il titolo del file è "${title}": sicuro che sia ${monthLabel(month)}?`);

  // Colonne: l'n-esima colonna con una certa intestazione è l'n-esima di COLUMNS con la stessa intestazione.
  const colOf = new Map<number, number>(); // colonna del foglio → indice di COLUMNS
  const unknown: string[] = [];
  const seen = new Map<string, number>();
  const lastCol = Math.max(ws.columnCount, COLUMNS.length + dc);
  for (let c = dc + 1; c <= lastCol; c++) {
    const labels = Array.from({ length: HEADER_DEPTH }, (_, i) => text(ws.getCell(r0 + i, c)));
    const p = pathOf(labels);
    if (!p) continue;
    const n = seen.get(p) ?? 0;
    seen.set(p, n + 1);
    const j = EXPECTED.findIndex((e, j) => e === p && EXPECTED.slice(0, j).filter((x) => x === p).length === n);
    if (j >= 0) colOf.set(c, j);
    else unknown.push(labels.filter(Boolean).join(' · '));
  }
  if (!colOf.size) throw new Error('Nel file non riconosco nessuna colonna dei turni. Usa il file scaricato con "Esporta Excel".');

  // Giorni: "lun 01" (o una data vera) nella colonna "Giorno", fino alla legenda.
  const days = new Set(daysOfMonth(month));
  const values = new Map<string, Map<number, string>>();
  for (let r = r0 + HEADER_DEPTH; r <= ws.rowCount; r++) {
    const cell = ws.getCell(r, dc);
    const t = text(cell);
    if (norm(t) === 'legenda') break;
    if (!t) continue;
    let date: string | null = null;
    if (cell.value instanceof Date) {
      const d = cell.value;
      date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    } else {
      const m = t.match(/(\d{1,2})\s*$/);
      if (m) date = `${month}-${m[1].padStart(2, '0')}`;
    }
    if (!date || !days.has(date)) {
      problems.push(`Riga ${r}: "${t}" non è un giorno di ${monthLabel(month)}, la salto.`);
      continue;
    }
    const dow = norm(t).match(/^[a-z]{3}/)?.[0];
    if (dow && dow !== dayLabel(date).dow && !(cell.value instanceof Date))
      problems.push(`Riga ${r}: "${t}" ma il ${Number(date.slice(8))} è ${dayLabel(date).dow}. Uso il numero del giorno.`);
    if (values.has(date)) problems.push(`Il giorno ${Number(date.slice(8))} compare due volte: uso l'ultima riga.`);
    const row = new Map<number, string>();
    for (const [c, j] of colOf) row.set(j, cleanText(text(ws.getCell(r, c))));
    // "Nome (dalle 12)" in un posto PS di giorno = PS turno lungo (file di prima della colonna "Turno lungo").
    for (const [c, j] of colOf) {
      const raw = text(ws.getCell(r, c));
      const { slot } = COLUMNS[j];
      if (!DALLE_12.test(raw) || slot === 'PS_LUNGO' || !DAY_PS.includes(slot)) continue;
      const name = row.get(j) ?? '';
      const lungo = row.get(LUNGO);
      if (lungo && norm(lungo) !== norm(name)) {
        problems.push(`${dayLabel(date).dow} ${Number(date.slice(8))}: "${raw}" in ${columnLabel(j)} ma il turno lungo è già di ${lungo}: lascio com'è.`);
        continue;
      }
      row.set(LUNGO, name);
      row.set(j, '');
      problems.push(`${dayLabel(date).dow} ${Number(date.slice(8))}: "${raw}" in ${columnLabel(j)} → PS turno lungo (12–18); ${columnLabel(j)} resta vuoto.`);
    }
    values.set(date, row);
  }
  if (!values.size) throw new Error(`Nel file non trovo nessun giorno di ${monthLabel(month)}.`);

  return { title, values, found: [...new Set(colOf.values())].sort((a, b) => a - b), unknown, problems };
}

/** Un cambiamento rispetto all'app: cella (data + colonna), testo attuale e testo del file. */
export interface Change {
  date: string;
  col: number;
  from: string;
  to: string;
}

/** Cosa diventa un nome del file: una persona, la ruota comune (col nome) o un nome esterno. */
export type Choice = { kind: 'person'; id: string } | { kind: 'ruota' } | { kind: 'ext' };

export interface NameInfo {
  /** Testo come scritto nel file (la prima volta). */
  text: string;
  /** Scelta proposta. */
  choice: Choice;
  /** true se il nome corrisponde esattamente a una persona: non serve chiedere. */
  sure: boolean;
  /** Celle in cui compare. */
  count: number;
  /** Compare solo nel secondo posto di notte dove c'è la ruota comune. */
  ruotaOk: boolean;
}

const isRuotaCell = (date: string, col: number) => {
  const { slot, idx } = COLUMNS[col];
  return slot === 'PS_NOTTE' && idx === 1 && ruotaCanCover(slot, date);
};

/** Confronta il file con il calendario attuale e propone come leggere ogni nome. */
export function diff(
  parsed: ParsedSheet,
  ctx: { data: AppData; cells: Record<string, Cell>; roster: Roster; demand: Position[][]; month: string },
): { changes: Change[]; names: Map<string, NameInfo> } {
  const { data, cells, roster, demand, month } = ctx;
  const active = new Set(daysOfMonth(month).flatMap((d) => roster.activeOn(d).map((x) => x.person.id)));
  const ruotaKnown = new Set(Object.values(data.ruotaNames ?? {}).map(norm));
  const changes: Change[] = [];
  for (const day of demand) {
    const date = day[0].date;
    const row = parsed.values.get(date);
    if (!row) continue;
    for (const [col, to] of row) {
      const { slot, idx } = COLUMNS[col];
      const from = calendarCell({ data, cells, roster }, day, slot, idx).text;
      if (norm(from) !== norm(to)) changes.push({ date, col, from, to });
    }
  }

  const names = new Map<string, NameInfo>();
  for (const ch of changes) {
    const t = norm(ch.to);
    if (!t) continue;
    const info = names.get(t);
    if (info) {
      info.count++;
      info.ruotaOk &&= isRuotaCell(ch.date, ch.col);
      continue;
    }
    const ruotaOk = isRuotaCell(ch.date, ch.col);
    let choice: Choice = { kind: 'ext' };
    let sure = false;
    // Persone con lo stesso nome: prima quelle attive nel mese.
    const exact = data.people.filter((p) => norm(p.name) === t).sort((a, b) => Number(active.has(b.id)) - Number(active.has(a.id)));
    if (t === 'ruota comune') {
      choice = { kind: 'ruota' };
      sure = true;
    } else if (exact.length) {
      choice = { kind: 'person', id: exact[0].id };
      sure = exact.length === 1 || !active.has(exact[1].id);
    } else {
      // Nome parziale ("Rossi M.", "Mario Rossi"): una sola persona attiva con una parola in comune.
      const words = t.split(/[\s.,'-]+/).filter((w) => w.length >= 3);
      const partial = data.people.filter(
        (p) => active.has(p.id) && (norm(p.name).includes(t) || words.some((w) => norm(p.name).split(/[\s'-]+/).includes(w))),
      );
      if (ruotaOk && ruotaKnown.has(t)) choice = { kind: 'ruota' };
      else if (partial.length === 1) choice = { kind: 'person', id: partial[0].id };
      else if (ruotaOk) choice = { kind: 'ruota' };
    }
    names.set(t, { text: ch.to, choice, sure, count: 1, ruotaOk });
  }
  // "Ruota comune" scritto dove la ruota non c'è: diventa un nome esterno, da controllare.
  for (const info of names.values()) if (info.choice.kind === 'ruota' && !info.ruotaOk && norm(info.text) !== 'ruota comune') info.choice = { kind: 'ext' };
  return { changes, names };
}

/** Applica i cambiamenti: celle nuove come modifiche manuali, nomi della ruota comune, blocco del mese. */
export function applyImport(
  d: AppData,
  month: string,
  changes: Change[],
  choiceOf: (text: string) => Choice,
  lock: boolean,
): AppData {
  const cells = { ...(d.assignments[month] ?? {}) };
  const ruotaNames = { ...(d.ruotaNames ?? {}) };
  for (const ch of changes) {
    const { slot, idx } = COLUMNS[ch.col];
    const k = keyOf({ date: ch.date, slot, idx });
    const secondNight = slot === 'PS_NOTTE' && idx === 1;
    if (secondNight) delete ruotaNames[ch.date];
    if (!ch.to.trim()) {
      delete cells[k];
      continue;
    }
    const c = choiceOf(norm(ch.to));
    if (c.kind === 'ruota' && ruotaCanCover(slot, ch.date)) {
      cells[k] = { who: RUOTA, source: 'manual' };
      if (secondNight && norm(ch.to) !== 'ruota comune') ruotaNames[ch.date] = ch.to.trim();
    } else if (c.kind === 'person') cells[k] = { who: c.id, source: 'manual' };
    else cells[k] = { who: EXTERNAL + ch.to.trim(), source: 'manual' };
  }
  const lockedMonths = { ...(d.lockedMonths ?? {}) };
  if (lock) lockedMonths[month] = true;
  return { ...d, assignments: { ...d.assignments, [month]: cells }, ruotaNames, lockedMonths };
}
