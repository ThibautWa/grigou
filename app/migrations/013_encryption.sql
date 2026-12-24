-- Migration 013 : chiffrement des emails, noms et libellés (voir src/lib/crypto.ts)
-- Rejouable sans risque : appliquée à chaque déploiement (voir .github/workflows/deploy.yml).
-- Ici, seulement la place pour des valeurs chiffrées, plus longues. Le chiffrement
-- lui-même est fait par l'application à son démarrage : la clé n'est jamais donnée à la base.

-- Vue de la migration 006, jamais utilisée par l'application : elle empêche de changer ces colonnes.
DROP VIEW IF EXISTS user_accessible_wallets;

ALTER TABLE users ALTER COLUMN email TYPE TEXT, ALTER COLUMN first_name TYPE TEXT, ALTER COLUMN last_name TYPE TEXT;
ALTER TABLE wallets ALTER COLUMN name TYPE TEXT;
ALTER TABLE transactions ALTER COLUMN category TYPE TEXT, ALTER COLUMN import_ref TYPE TEXT;
ALTER TABLE categories ALTER COLUMN name TYPE TEXT;

-- Un email chiffré n'est jamais deux fois le même : c'est son empreinte qui le retrouve et reste unique.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_index CHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_index ON users(email_index);
DROP INDEX IF EXISTS idx_users_email;

-- Une valeur chiffrée avec la clé : l'application refuse de démarrer si elle ne sait pas la relire.
CREATE TABLE IF NOT EXISTS encryption_check (
  id    BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  value TEXT NOT NULL
);
