-- Días del mes elegidos para un movimiento recurrente (p. ej. «15,31»; 31 = último día).
-- Solo se usan con frequency = 'custom'; NULL mantiene el cálculo por intervalo.
ALTER TABLE recurring_rules ADD COLUMN pay_days TEXT CHECK (pay_days IS NULL OR frequency = 'custom');
-- Qué hacer si la fecha cae en sábado o domingo.
ALTER TABLE recurring_rules ADD COLUMN weekend_rule TEXT NOT NULL DEFAULT 'none' CHECK (weekend_rule IN ('none', 'before', 'after'));

-- Las suscripciones que conservan el icono y color de fábrica pasan a identificarse por su nombre.
UPDATE subscriptions SET icon = 'auto' WHERE icon = 'tv' AND color = '#338ced';
