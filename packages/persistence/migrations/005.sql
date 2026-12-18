-- Cache reads and writes are disjoint subsets of input tokens.
ALTER TABLE usage_steps ADD COLUMN cache_writes int;
ALTER TABLE usage_days ADD COLUMN cache_writes bigint NOT NULL DEFAULT 0;
