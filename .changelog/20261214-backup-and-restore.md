Added: Backup and restore commands write and read a directory holding a database dump, a Git bundle per workspace, the attachments and a manifest of hashes, and a reference Compose file runs Quill with PostgreSQL 17.
Changed: The container image includes `pg_dump` and `pg_restore`, and its build fails if git is older than 2.49.
