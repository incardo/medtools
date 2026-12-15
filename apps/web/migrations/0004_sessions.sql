-- Meno righe lette dalla cronologia (limite giornaliero di D1: 5 milioni di righe lette).
-- 15/12/2026: molti "Annulla solo questa" di fila hanno superato il limite, perché ogni chiamata scorreva tutta kv_log.

-- Inizio della cronologia (MAX(t) WHERE note = 'base'): con l'indice legge una riga invece di tutta la tabella.
CREATE INDEX IF NOT EXISTS kv_log_note ON kv_log (note, t);

-- Riassunto di ogni scrittura per istante e ambito (quello che mostra la lista della cronologia), scritto insieme a
-- kv_log da writeOps: la lista legge una riga per modifica invece di una per cella.
CREATE TABLE IF NOT EXISTS kv_sessions (
  t INTEGER NOT NULL,
  kind TEXT NOT NULL,
  scope TEXT,
  n INTEGER NOT NULL,
  del INTEGER NOT NULL,
  sugg INTEGER NOT NULL,
  dates TEXT,
  who TEXT,
  note TEXT,
  vals TEXT
);
CREATE INDEX IF NOT EXISTS kv_sessions_t ON kv_sessions (t);

-- Riassunto delle scritture già fatte (una volta sola).
INSERT INTO kv_sessions (t, kind, scope, n, del, sugg, dates, who, note, vals)
SELECT t, kind, scope, COUNT(*), SUM(v IS NULL), COALESCE(SUM(v LIKE '%"source":"suggested"%'), 0),
       GROUP_CONCAT(DISTINCT d), MAX(who), MAX(note),
       CASE WHEN kind = 'gen' THEN GROUP_CONCAT(v, char(30)) END
FROM (
  SELECT t, v, who, note, kind,
    CASE kind WHEN 'cell' THEN substr(rest, 1, 7) WHEN 'ruota' THEN substr(rest, 1, 7) WHEN 'gen' THEN substr(rest, 1, 7)
      WHEN 'absence' THEN substr(rest, 1, instr(rest, '|') - 1) WHEN 'enrollment' THEN substr(rest, 1, instr(rest, '|') - 1)
      WHEN 'fbvote' THEN substr(rest, 1, instr(rest, '|') - 1) ELSE rest END AS scope,
    CASE kind WHEN 'cell' THEN substr(rest, 9, 10) WHEN 'ruota' THEN rest WHEN 'absence' THEN substr(rest, instr(rest, '|') + 1) END AS d
  FROM (SELECT t, v, who, note, substr(k, 1, instr(k, ':') - 1) AS kind, substr(k, instr(k, ':') + 1) AS rest FROM kv_log)
)
GROUP BY t, kind, scope;
