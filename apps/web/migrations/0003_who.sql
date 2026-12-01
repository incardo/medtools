-- Chi ha fatto ogni scrittura: il nome dato al login (salvato nel cookie di sessione firmato).
ALTER TABLE kv_log ADD COLUMN who TEXT;
