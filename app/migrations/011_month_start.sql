-- Migration 011 : mois calés sur le jour de paie (réglage personnel, par utilisateur)
-- Rejouable sans risque : appliquée à chaque déploiement (voir .github/workflows/deploy.yml).

-- Jour habituel du début de mois. NULL = jamais choisi (le mois commence le 1er).
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS month_start_day SMALLINT
    CHECK (month_start_day BETWEEN 1 AND 31);

-- Récurrence de paie marquée « Début de mois » : son jour devient le jour habituel.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS month_start_transaction_id INTEGER
    REFERENCES transactions(id) ON DELETE SET NULL;

-- Mois qui ne commencent pas le jour habituel. `month` = 1er jour du mois calendaire
-- où tombe le début habituel. Début réel = (date de la paie marquée, sinon jour
-- habituel) + shift_days. Les transactions ne sont jamais modifiées.
CREATE TABLE IF NOT EXISTS month_starts (
  user_id        INTEGER  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month          DATE     NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  transaction_id INTEGER  REFERENCES transactions(id) ON DELETE CASCADE,
  shift_days     SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, month)
);

CREATE INDEX IF NOT EXISTS idx_month_starts_transaction_id ON month_starts(transaction_id);
CREATE INDEX IF NOT EXISTS idx_users_month_start_transaction_id ON users(month_start_transaction_id);
