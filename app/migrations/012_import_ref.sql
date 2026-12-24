-- Migration 012 : import des relevés bancaires (OFX)
-- Rejouable sans risque : appliquée à chaque déploiement (voir .github/workflows/deploy.yml).

-- Empreinte de l'opération bancaire (SHA-256 du compte, de l'identifiant donné par la
-- banque, de la date et du montant). NULL = saisie à la main. Le numéro de compte
-- lui-même n'est jamais enregistré.
ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS import_ref CHAR(64);

-- Une opération bancaire ne peut être importée qu'une fois par portefeuille.
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_import_ref
  ON transactions(wallet_id, import_ref) WHERE import_ref IS NOT NULL;
