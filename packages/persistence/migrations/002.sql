ALTER TABLE artifacts ADD COLUMN filename text;
ALTER TABLE revisions
  ADD COLUMN report jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(report) = 'object'),
  ADD COLUMN original_preview_id uuid,
  ADD FOREIGN KEY (session_id, original_preview_id) REFERENCES artifacts(session_id, id),
  ADD CHECK (original_preview_id IS NULL OR state = 'READY');

CREATE TABLE analysis_cache (
  session_id uuid NOT NULL REFERENCES sessions ON DELETE CASCADE,
  cache_key text NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY (session_id, cache_key)
);
