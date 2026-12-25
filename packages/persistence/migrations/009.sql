CREATE TABLE checkout_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES payment_orders(id),
  checkout_id text UNIQUE CHECK (length(checkout_id) BETWEEN 1 AND 255),
  return_origin text NOT NULL,
  expires_at timestamptz NOT NULL,
  expired boolean NOT NULL DEFAULT false,
  CHECK (NOT expired OR checkout_id IS NOT NULL)
);
CREATE UNIQUE INDEX one_current_checkout ON checkout_attempts(order_id) WHERE NOT expired;
