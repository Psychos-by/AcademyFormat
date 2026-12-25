CREATE TABLE payment_events (
  mode text NOT NULL,
  event_id text NOT NULL,
  attempt_id uuid NOT NULL REFERENCES checkout_attempts(id),
  PRIMARY KEY (mode,event_id)
);
ALTER TABLE checkout_attempts
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN outcome text CHECK (outcome IN ('open','pending','failed','expired','paid','refunded')),
  ADD COLUMN payment_id text UNIQUE;
ALTER TABLE payment_orders DROP CONSTRAINT payment_orders_state_check,
  ADD CHECK (state IN ('open','paid','review','refunded'));

-- A second successful attempt must never replace the original entitlement.
-- Keep it visible to support until its own charge is fully refunded.
CREATE VIEW payment_review AS
  SELECT o.mode,o.id AS order_id,a.id AS attempt_id,a.checkout_id,a.payment_id,o.currency,o.amount,
    CASE WHEN a.payment_id<>o.payment_id THEN 'duplicate' ELSE 'late' END AS reason
  FROM payment_orders o JOIN checkout_attempts a ON a.order_id=o.id
  WHERE a.outcome='paid' AND (o.state='review' OR a.payment_id<>o.payment_id);
