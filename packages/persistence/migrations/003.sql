ALTER TABLE revisions ADD COLUMN request_id uuid, ADD UNIQUE(session_id,request_id);
ALTER TABLE sessions
  ADD COLUMN current_id uuid,
  ADD COLUMN job_id uuid,
  ADD COLUMN change_count integer NOT NULL DEFAULT 0 CHECK (change_count >= 0),
  ADD FOREIGN KEY (id,current_id) REFERENCES revisions(session_id,id),
  ADD FOREIGN KEY (id,job_id) REFERENCES revisions(session_id,id);

-- P12 permitted multiple branches. Keep the newest published result as the baseline.
UPDATE sessions s SET current_id=(
  SELECT id FROM revisions WHERE session_id=s.id AND state='READY'
  ORDER BY created_at DESC,id DESC LIMIT 1
);
UPDATE revisions SET state='CANCELLED',lease=NULL,lease_until=NULL
  WHERE state NOT IN ('READY','FAILED','CANCELLED');
