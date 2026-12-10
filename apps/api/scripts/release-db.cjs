// Runs inside the private Container Apps migration job after prisma migrate deploy.
const { Client } = require('pg');

async function release() {
  const { DIRECT_URL, RUNTIME_DB_PASSWORD, AUTH_JWT_ISSUER } = process.env;
  if (!DIRECT_URL || !RUNTIME_DB_PASSWORD || !AUTH_JWT_ISSUER) throw new Error('Missing release configuration');
  const client = new Client({ connectionString: DIRECT_URL, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portfolio_app') THEN
          CREATE ROLE portfolio_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
        END IF;
      END $$`);
    const { rows: [{ ddl }] } = await client.query(
      "SELECT format('ALTER ROLE portfolio_app PASSWORD %L', $1::text) AS ddl", [RUNTIME_DB_PASSWORD],
    );
    await client.query(ddl);
    await client.query(`
      GRANT CONNECT ON DATABASE portfolio TO portfolio_app;
      GRANT USAGE ON SCHEMA public TO portfolio_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO portfolio_app;
      REVOKE ALL ON TABLE "_prisma_migrations" FROM portfolio_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO portfolio_app;
      INSERT INTO "Tenant" (id, name) VALUES ('staging-demo', 'Staging smoke workspace') ON CONFLICT DO NOTHING;
      INSERT INTO "SpendBucket" (id, "workspaceId", period, currency, "capMicroEur")
        VALUES (gen_random_uuid()::text, 'staging-demo', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'), 'EUR', 100000)
        ON CONFLICT DO NOTHING;`);
    const { rows: [{ id }] } = await client.query(`
      INSERT INTO "User" (id, issuer, subject, "displayName")
      VALUES (gen_random_uuid()::text, $1, 'staging-smoke', 'Staging smoke operator')
      ON CONFLICT (issuer, subject) DO UPDATE SET "displayName" = EXCLUDED."displayName"
      RETURNING id`, [AUTH_JWT_ISSUER]);
    await client.query(`
      INSERT INTO "Membership" (id, "workspaceId", "userId", role)
      VALUES (gen_random_uuid()::text, 'staging-demo', $1, 'OWNER') ON CONFLICT DO NOTHING`, [id]);
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
}

release().catch(error => {
  // PostgreSQL diagnostics can contain a statement and interpolated credentials.
  console.error('Staging database release setup failed', error.code ?? error.name);
  process.exitCode = 1;
});
