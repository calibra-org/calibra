-- Provision the dedicated `raayti_test` database alongside the dev `raayti` database on first
-- volume init, so `pnpm --filter @raayti/api test` (which points at raayti_test via .env.test)
-- works without manual setup. Re-runs only on `just db-reset` (volume rebuild).

CREATE DATABASE raayti_test OWNER raayti;
GRANT ALL PRIVILEGES ON DATABASE raayti_test TO raayti;
