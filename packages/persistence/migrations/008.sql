-- Existing preview_id and original_preview_id are private clean renders.
-- Never backfill derivative references from them.
ALTER TABLE artifacts DROP CONSTRAINT artifacts_kind_check,
  ADD CHECK (kind IN ('original','guide','document','preview','watermarked'));
ALTER TABLE revisions
  ADD COLUMN watermarked_id uuid,
  ADD COLUMN original_watermarked_id uuid,
  ADD FOREIGN KEY (session_id,watermarked_id) REFERENCES artifacts(session_id,id),
  ADD FOREIGN KEY (session_id,original_watermarked_id) REFERENCES artifacts(session_id,id),
  ADD CHECK ((watermarked_id IS NULL) = (original_watermarked_id IS NULL)),
  ADD CHECK (watermarked_id IS NULL OR state='READY');

CREATE FUNCTION paid_order(owner_id uuid, provider_mode text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT FROM payment_orders
    WHERE session_id=owner_id AND state='paid' AND mode=provider_mode)
$$;

-- Pre-enforcement child jobs cannot run unpaid. Leave the last READY result
-- selected and let its owner explicitly retry after purchase.
UPDATE revisions r SET state='FAILED',lease=NULL,lease_until=NULL,
  report='{"error":"Payment required"}'
FROM sessions s WHERE r.id=s.job_id AND r.parent_id IS NOT NULL
  AND r.state IN ('QUEUED','ANALYZING','FORMATTING','VALIDATING','RENDERING')
  AND NOT EXISTS (SELECT FROM payment_orders WHERE session_id=s.id AND state='paid');
