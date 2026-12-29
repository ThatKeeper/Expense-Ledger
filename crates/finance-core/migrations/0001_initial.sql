-- Finance Desk: esquema inicial.
-- Convenciones: importes en unidades menores (centavos) como INTEGER; fechas
-- civiles 'AAAA-MM-DD'; marcas de tiempo en UTC ISO-8601; tasas como texto decimal.

CREATE TABLE currencies (
  code       TEXT PRIMARY KEY CHECK (length(code) = 3 AND code = upper(code)),
  name       TEXT NOT NULL CHECK (length(trim(name)) > 0),
  symbol     TEXT NOT NULL CHECK (length(trim(symbol)) > 0),
  decimals   INTEGER NOT NULL DEFAULT 2 CHECK (decimals BETWEEN 0 AND 4),
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE exchange_rates (
  id             TEXT PRIMARY KEY,
  base_currency  TEXT NOT NULL REFERENCES currencies(code),
  quote_currency TEXT NOT NULL REFERENCES currencies(code),
  rate           TEXT NOT NULL CHECK (CAST(rate AS REAL) > 0),
  effective_date TEXT NOT NULL CHECK (effective_date IS date(effective_date)),
  created_at     TEXT NOT NULL,
  CHECK (base_currency <> quote_currency),
  UNIQUE (base_currency, quote_currency, effective_date)
);

CREATE TABLE accounts (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL CHECK (length(trim(name)) > 0),
  type                  TEXT NOT NULL CHECK (type IN ('cash', 'bank', 'card', 'savings', 'other')),
  custom_type           TEXT,
  currency              TEXT NOT NULL REFERENCES currencies(code),
  initial_balance_minor INTEGER NOT NULL DEFAULT 0,
  color                 TEXT NOT NULL,
  icon                  TEXT NOT NULL,
  is_active             INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE TABLE categories (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind       TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
  color      TEXT NOT NULL,
  icon       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (kind, name COLLATE NOCASE)
);

CREATE TABLE recurring_rules (
  id              TEXT PRIMARY KEY,
  type            TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  description     TEXT NOT NULL,
  amount_minor    INTEGER NOT NULL CHECK (amount_minor > 0),
  account_id      TEXT NOT NULL REFERENCES accounts(id),
  to_account_id   TEXT REFERENCES accounts(id),
  to_amount_minor INTEGER CHECK (to_amount_minor > 0),
  category_id     TEXT REFERENCES categories(id),
  payment_method  TEXT,
  notes           TEXT,
  frequency       TEXT NOT NULL CHECK (frequency IN ('weekly', 'semimonthly', 'monthly', 'quarterly', 'semiannual', 'annual', 'custom')),
  interval_count  INTEGER NOT NULL DEFAULT 1 CHECK (interval_count BETWEEN 1 AND 999),
  interval_unit   TEXT NOT NULL DEFAULT 'month' CHECK (interval_unit IN ('day', 'week', 'month', 'year')),
  anchor_day      INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
  next_date       TEXT NOT NULL CHECK (next_date IS date(next_date)),
  end_date        TEXT CHECK (end_date IS date(end_date)),
  is_auto         INTEGER NOT NULL DEFAULT 0 CHECK (is_auto IN (0, 1)),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'finished')),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  CHECK ((type = 'transfer') = (to_account_id IS NOT NULL)),
  CHECK (to_account_id IS NULL OR to_account_id <> account_id)
);

CREATE TABLE subscriptions (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description    TEXT,
  provider       TEXT,
  price_minor    INTEGER NOT NULL CHECK (price_minor > 0),
  currency       TEXT NOT NULL REFERENCES currencies(code),
  frequency      TEXT NOT NULL CHECK (frequency IN ('weekly', 'semimonthly', 'monthly', 'quarterly', 'semiannual', 'annual', 'custom')),
  interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count BETWEEN 1 AND 999),
  interval_unit  TEXT NOT NULL DEFAULT 'month' CHECK (interval_unit IN ('day', 'week', 'month', 'year')),
  anchor_day     INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
  start_date     TEXT NOT NULL CHECK (start_date IS date(start_date)),
  next_due_date  TEXT NOT NULL CHECK (next_due_date IS date(next_due_date)),
  category_id    TEXT REFERENCES categories(id),
  account_id     TEXT NOT NULL REFERENCES accounts(id),
  -- 'Vencida' no se almacena: se deriva de next_due_date para que nunca quede obsoleta.
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
  notes          TEXT,
  url            TEXT,
  color          TEXT NOT NULL,
  icon           TEXT NOT NULL,
  cancelled_at   TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  CHECK (next_due_date >= start_date)
);

CREATE TABLE transactions (
  id                    TEXT PRIMARY KEY,
  type                  TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  description           TEXT NOT NULL CHECK (length(trim(description)) > 0),
  -- Importe que afecta a la cuenta, siempre en la moneda de la cuenta.
  amount_minor          INTEGER NOT NULL CHECK (amount_minor > 0),
  currency              TEXT NOT NULL REFERENCES currencies(code),
  account_id            TEXT NOT NULL REFERENCES accounts(id),
  to_account_id         TEXT REFERENCES accounts(id),
  to_amount_minor       INTEGER CHECK (to_amount_minor > 0),
  -- Importe y moneda del cargo cuando difieren de los de la cuenta.
  original_amount_minor INTEGER CHECK (original_amount_minor > 0),
  original_currency     TEXT REFERENCES currencies(code),
  category_id           TEXT REFERENCES categories(id),
  date                  TEXT NOT NULL CHECK (date IS date(date)),
  payment_method        TEXT NOT NULL DEFAULT 'other' CHECK (payment_method IN ('cash', 'card', 'transfer', 'debit', 'other')),
  notes                 TEXT,
  source                TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'subscription', 'recurring', 'import')),
  subscription_id       TEXT REFERENCES subscriptions(id),
  recurring_rule_id     TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
  recurring_date        TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  deleted_at            TEXT,
  CHECK ((type = 'transfer') = (to_account_id IS NOT NULL)),
  CHECK ((to_account_id IS NULL) = (to_amount_minor IS NULL)),
  CHECK (to_account_id IS NULL OR to_account_id <> account_id),
  CHECK (type <> 'transfer' OR category_id IS NULL),
  CHECK ((original_amount_minor IS NULL) = (original_currency IS NULL)),
  CHECK ((source = 'subscription') = (subscription_id IS NOT NULL))
);
CREATE INDEX idx_tx_date ON transactions(date) WHERE deleted_at IS NULL;
CREATE INDEX idx_tx_account ON transactions(account_id, date);
CREATE INDEX idx_tx_to_account ON transactions(to_account_id, date) WHERE to_account_id IS NOT NULL;
CREATE INDEX idx_tx_category ON transactions(category_id, date);
CREATE INDEX idx_tx_subscription ON transactions(subscription_id) WHERE subscription_id IS NOT NULL;
-- Una ocurrencia de un movimiento recurrente solo puede registrarse una vez.
CREATE UNIQUE INDEX uq_tx_recurring ON transactions(recurring_rule_id, recurring_date) WHERE recurring_rule_id IS NOT NULL;

CREATE TRIGGER trg_tx_currency_insert BEFORE INSERT ON transactions
WHEN NEW.currency <> (SELECT currency FROM accounts WHERE id = NEW.account_id)
BEGIN SELECT RAISE(ABORT, 'La moneda del movimiento no coincide con la de la cuenta'); END;
CREATE TRIGGER trg_tx_currency_update BEFORE UPDATE OF currency, account_id ON transactions
WHEN NEW.currency <> (SELECT currency FROM accounts WHERE id = NEW.account_id)
BEGIN SELECT RAISE(ABORT, 'La moneda del movimiento no coincide con la de la cuenta'); END;
CREATE TRIGGER trg_account_currency BEFORE UPDATE OF currency ON accounts
WHEN NEW.currency <> OLD.currency AND EXISTS (SELECT 1 FROM transactions WHERE account_id = OLD.id OR to_account_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'No se puede cambiar la moneda de una cuenta con movimientos'); END;

CREATE TABLE subscription_payments (
  id                   TEXT PRIMARY KEY,
  subscription_id      TEXT NOT NULL REFERENCES subscriptions(id),
  due_date             TEXT NOT NULL CHECK (due_date IS date(due_date)),
  paid_date            TEXT CHECK (paid_date IS date(paid_date)),
  amount_minor         INTEGER NOT NULL CHECK (amount_minor > 0),
  currency             TEXT NOT NULL REFERENCES currencies(code),
  account_id           TEXT REFERENCES accounts(id),
  account_amount_minor INTEGER CHECK (account_amount_minor > 0),
  status               TEXT NOT NULL CHECK (status IN ('completed', 'skipped', 'voided')),
  -- El vencimiento era el siguiente por pagar: anularlo devuelve la suscripción a esa fecha.
  advanced_cycle       INTEGER NOT NULL DEFAULT 0 CHECK (advanced_cycle IN (0, 1)),
  transaction_id       TEXT UNIQUE REFERENCES transactions(id),
  notes                TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  CHECK (status <> 'completed' OR (transaction_id IS NOT NULL AND paid_date IS NOT NULL AND account_id IS NOT NULL))
);
-- Un vencimiento solo admite un pago vigente: barrera final contra duplicados.
CREATE UNIQUE INDEX uq_payment_cycle ON subscription_payments(subscription_id, due_date) WHERE status <> 'voided';
CREATE INDEX idx_payment_paid ON subscription_payments(paid_date);

CREATE TABLE budgets (
  id              TEXT PRIMARY KEY,
  category_id     TEXT NOT NULL REFERENCES categories(id),
  period          TEXT NOT NULL CHECK (period IN ('weekly', 'monthly', 'yearly', 'custom')),
  amount_minor    INTEGER NOT NULL CHECK (amount_minor > 0),
  currency        TEXT NOT NULL REFERENCES currencies(code),
  start_date      TEXT CHECK (start_date IS date(start_date)),
  end_date        TEXT CHECK (end_date IS date(end_date)),
  alert_threshold INTEGER NOT NULL DEFAULT 80 CHECK (alert_threshold BETWEEN 1 AND 100),
  is_alert        INTEGER NOT NULL DEFAULT 1 CHECK (is_alert IN (0, 1)),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  CHECK (period <> 'custom' OR (start_date IS NOT NULL AND end_date IS NOT NULL AND end_date >= start_date))
);
CREATE UNIQUE INDEX uq_budget_category_period ON budgets(category_id, period) WHERE period <> 'custom';

CREATE TABLE savings_goals (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description  TEXT,
  target_minor INTEGER NOT NULL CHECK (target_minor > 0),
  currency     TEXT NOT NULL REFERENCES currencies(code),
  deadline     TEXT CHECK (deadline IS date(deadline)),
  color        TEXT NOT NULL,
  icon         TEXT NOT NULL,
  is_archived  INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE savings_contributions (
  id           TEXT PRIMARY KEY,
  goal_id      TEXT NOT NULL REFERENCES savings_goals(id),
  kind         TEXT NOT NULL CHECK (kind IN ('deposit', 'withdrawal')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  date         TEXT NOT NULL CHECK (date IS date(date)),
  notes        TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_contrib_goal ON savings_contributions(goal_id, date);

CREATE TABLE financial_events (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL CHECK (length(trim(title)) > 0),
  date         TEXT NOT NULL CHECK (date IS date(date)),
  amount_minor INTEGER CHECK (amount_minor > 0),
  currency     TEXT REFERENCES currencies(code),
  notes        TEXT,
  is_done      INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  CHECK ((amount_minor IS NULL) = (currency IS NULL))
);
CREATE INDEX idx_events_date ON financial_events(date);

CREATE TABLE app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE notification_states (
  key          TEXT PRIMARY KEY,
  is_read      INTEGER NOT NULL DEFAULT 0,
  is_dismissed INTEGER NOT NULL DEFAULT 0,
  is_delivered INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL
);

-- Registro de qué filas pertenecen a los datos de demostración.
CREATE TABLE demo_records (
  table_name TEXT NOT NULL,
  record_id  TEXT NOT NULL,
  PRIMARY KEY (table_name, record_id)
);

-- Asientos por cuenta: una transferencia produce dos, uno por cada cuenta.
CREATE VIEW ledger_entries AS
  SELECT id AS transaction_id, account_id, date,
         CASE type WHEN 'income' THEN amount_minor ELSE -amount_minor END AS signed_minor
    FROM transactions WHERE deleted_at IS NULL
  UNION ALL
  SELECT id, to_account_id, date, to_amount_minor
    FROM transactions WHERE deleted_at IS NULL AND type = 'transfer';

INSERT INTO currencies (code, name, symbol, decimals, created_at) VALUES
  ('DOP', 'Peso dominicano', 'RD$', 2, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('USD', 'Dólar estadounidense', 'US$', 2, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));

INSERT INTO categories (id, name, kind, color, icon, created_at, updated_at)
SELECT 'cat-' || column1, column2, column3, column4, column5,
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM (VALUES
  ('salario', 'Salario', 'income', '#0aac23', 'briefcase'),
  ('trabajos', 'Trabajos', 'income', '#00a888', 'hammer'),
  ('ventas', 'Ventas', 'income', '#338ced', 'store'),
  ('regalos', 'Regalos', 'income', '#e24d8b', 'gift'),
  ('otros-ingresos', 'Otros', 'income', '#7c8aa0', 'circle'),
  ('alimentacion', 'Alimentación', 'expense', '#e76624', 'utensils'),
  ('transporte', 'Transporte', 'expense', '#338ced', 'car'),
  ('estudios', 'Estudios', 'expense', '#9887ef', 'graduation'),
  ('entretenimiento', 'Entretenimiento', 'expense', '#e24d8b', 'film'),
  ('tecnologia', 'Tecnología', 'expense', '#00a888', 'laptop'),
  ('salud', 'Salud', 'expense', '#eb6263', 'heart'),
  ('servicios', 'Servicios', 'expense', '#d28e05', 'plug'),
  ('compras', 'Compras', 'expense', '#0aac23', 'bag'),
  ('otros-gastos', 'Otros', 'expense', '#7c8aa0', 'circle')
);
