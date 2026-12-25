-- Access is derived from a paid order. Legacy sessions have none.
CREATE TABLE payment_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES sessions ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  mode text NOT NULL CHECK (mode IN ('mock','test','live')),
  currency text NOT NULL CHECK (currency IN ('PLN','EUR')),
  amount integer NOT NULL CHECK (amount > 0),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','paid','review')),
  payment_id text CHECK (length(payment_id) BETWEEN 1 AND 255),
  CHECK ((state = 'open') = (payment_id IS NULL)),
  UNIQUE (mode,payment_id)
);
CREATE UNIQUE INDEX one_active_order ON payment_orders(session_id)
  WHERE state IN ('open','paid');
