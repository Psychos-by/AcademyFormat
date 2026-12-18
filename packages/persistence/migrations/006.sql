-- Preserve the deadline disclosed to earlier sessions.
ALTER TABLE sessions ALTER COLUMN expires_at SET DEFAULT now() + interval '336 hours';
