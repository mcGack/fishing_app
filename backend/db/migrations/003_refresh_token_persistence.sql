-- Up Migration
-- Rozróżnienie sesji „zapamiętanej” (cookie trwałe) od sesji przeglądarkowej (cookie sesyjne).
-- Istniejące tokeny zachowują dotychczasowe zachowanie (persistent = true).
ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS persistent BOOLEAN NOT NULL DEFAULT true;

-- Down Migration
ALTER TABLE refresh_tokens DROP COLUMN IF EXISTS persistent;
