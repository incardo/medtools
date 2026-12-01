import type { Dispatch, SetStateAction } from 'react';
import { weekday } from '@medtools/engine';
import type { AppData } from './store';
import type { RecordMeta } from './sync';

export interface ViewProps {
  data: AppData;
  setData: Dispatch<SetStateAction<AppData>>;
  month: string;
  /** Password admin attiva su questo browser. */
  admin: boolean;
  /** Chiede la password admin se serve (`reason` spiega perché); true se l'azione può procedere. */
  requireAdmin: (reason: string) => Promise<boolean>;
  /** Nome di chi è collegato (dato al login). */
  user: string | null;
  /** Ultima modifica di un record del database (es. `cell:2026-12:...`): quando e chi. */
  metaOf: (key: string) => RecordMeta | undefined;
}

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const DAYS = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function dayLabel(date: string): { dow: string; day: string } {
  return { dow: DAYS[weekday(date)], day: date.slice(8, 10) };
}

export function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

/** Data di oggi (ora locale) in formato YYYY-MM-DD. */
export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Mese da aprire: quello di oggi se è tra i mesi gestiti, altrimenti il più vicino. */
export function defaultMonth(months: string[]): string {
  const now = todayISO().slice(0, 7);
  if (!months.length || months.includes(now)) return now;
  return now < months[0] ? months[0] : now > months[months.length - 1] ? months[months.length - 1] : now;
}

/** Data e ora brevi, es. "30/11 21:14". */
export const shortWhen = (t: number) =>
  new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
