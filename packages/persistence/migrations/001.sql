CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  credential_hash text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  revoked boolean NOT NULL DEFAULT false
);

CREATE TABLE artifacts (
  session_id uuid NOT NULL REFERENCES sessions ON DELETE CASCADE,
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('original', 'guide', 'document', 'preview')),
  sha256 text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  PRIMARY KEY (session_id, id)
);
CREATE UNIQUE INDEX one_original ON artifacts(session_id) WHERE kind = 'original';

-- Each revision doubles as its durable job. Only READY rows reference an output pair.
CREATE TABLE revisions (
  session_id uuid NOT NULL REFERENCES sessions ON DELETE CASCADE,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  original_id uuid NOT NULL,
  parent_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  settings jsonb NOT NULL,
  state text NOT NULL DEFAULT 'QUEUED' CHECK (state IN
    ('QUEUED','ANALYZING','NEEDS_REVIEW','FORMATTING','VALIDATING','RENDERING','READY','FAILED','CANCELLED')),
  attempts int NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  lease uuid UNIQUE,
  lease_until timestamptz,
  document_id uuid,
  preview_id uuid,
  UNIQUE (session_id, id),
  FOREIGN KEY (session_id, parent_id) REFERENCES revisions(session_id, id),
  FOREIGN KEY (session_id, original_id) REFERENCES artifacts(session_id, id),
  FOREIGN KEY (session_id, document_id) REFERENCES artifacts(session_id, id),
  FOREIGN KEY (session_id, preview_id) REFERENCES artifacts(session_id, id),
  CHECK ((lease IS NULL) = (lease_until IS NULL)),
  CHECK ((state = 'READY') = (document_id IS NOT NULL)),
  CHECK ((state = 'READY') = (preview_id IS NOT NULL))
);
CREATE INDEX claimable ON revisions(created_at, id) WHERE state = 'QUEUED' OR lease IS NOT NULL;
CREATE INDEX expiring ON sessions(expires_at);
