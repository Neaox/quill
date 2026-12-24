Added: `reference:schema` writes a schema artifact from one or more live Postgres databases, including indexes, checks, row-level security policies, triggers, partition keys and foreign key delete actions.
Fixed: The live Postgres schema reader now works without a schema filter, reads tables that have keys, and keeps every column of a composite unique or primary key.
