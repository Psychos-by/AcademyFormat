-- Keep anonymous totals across cleanup. Only the live session links them to jobs.
CREATE TABLE usage_days (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day date NOT NULL,
  session_id uuid REFERENCES sessions ON DELETE SET NULL,
  calls int NOT NULL DEFAULT 0,
  unknown_calls int NOT NULL DEFAULT 0,
  unpriced boolean NOT NULL DEFAULT false,
  input bigint NOT NULL DEFAULT 0,
  cached bigint NOT NULL DEFAULT 0,
  output bigint NOT NULL DEFAULT 0,
  cost bigint NOT NULL DEFAULT 0,
  reserved bigint NOT NULL DEFAULT 0,
  UNIQUE(day, session_id)
);
CREATE INDEX usage_session ON usage_days(session_id);
CREATE TABLE usage_steps (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  revision_id uuid NOT NULL REFERENCES revisions ON DELETE CASCADE,
  attempt int NOT NULL,
  started timestamptz NOT NULL DEFAULT clock_timestamp(),
  step text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('openai','cache','local','offline')),
  outcome text NOT NULL CHECK (outcome IN ('pending','success','failed','blocked')),
  model text,
  pricing jsonb,
  input int,
  cached int,
  output int,
  cost bigint,
  reserved bigint NOT NULL DEFAULT 0
);
CREATE INDEX usage_revision ON usage_steps(revision_id);
