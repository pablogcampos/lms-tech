// One-shot additive migration for the isolated Centro de Calidad V2 schema.
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { clientConfig, sameProject, verifyClientTls } = require('./quality-migrate.cjs');

const tables = ['records', 'events', 'evidence', 'links', 'plan_tasks', 'matrices', 'matrix_versions', 'recommendations', 'settings', 'access'];
const sql = fs.readFileSync(path.join(__dirname, '../migrations/20261217_quality_v2.sql'), 'utf8')
  .replace(/^begin;\s*$/mi, '').replace(/^commit;\s*$/mi, '');

async function main() {
  const value = process.env.SUPABASE_DB_URL?.trim().replace(/^(['"])(.*)\1$/, '$2');
  const api = process.env.SUPABASE_URL?.trim().replace(/^(['"])(.*)\1$/, '$2');
  if (!value || !api) throw Error('Faltan variables de conexión de Supabase');
  sameProject(value, api);
  const client = new Client(clientConfig(value));
  try {
    await client.connect();
    verifyClientTls(client);
    await client.query('begin');
    try {
      await client.query("set local lock_timeout='15s'; set local statement_timeout='90s'");
      await client.query('select pg_advisory_xact_lock(20261217, 2)');
      await client.query(sql);
      for (const name of tables) {
        const table = `public.quality_v2_${name}`;
        const result = await client.query("select c.relrowsecurity as rls, has_table_privilege('anon', $1, 'SELECT') as anon, has_table_privilege('authenticated', $1, 'SELECT') as authenticated, has_table_privilege('service_role', $1, 'SELECT,INSERT') as service from pg_class c where c.oid=$1::regclass", [table]);
        const row = result.rows[0];
        if (!row?.rls || row.anon || row.authenticated || !row.service) throw Error(`Permisos privados no válidos en ${table}`);
      }
      for (const signature of ['quality_v2_create(jsonb,jsonb,jsonb)', 'quality_v2_transition(uuid,integer,bigint,text,text,text)', 'quality_v2_complete_task(uuid,bigint,text,text)']) {
        const result = await client.query("select has_function_privilege('anon', $1, 'EXECUTE') as anon, has_function_privilege('authenticated', $1, 'EXECUTE') as authenticated, has_function_privilege('service_role', $1, 'EXECUTE') as service", [`public.${signature}`]);
        const row = result.rows[0];
        if (row.anon || row.authenticated || !row.service) throw Error(`Permisos privados no válidos en ${signature}`);
      }
      await client.query("notify pgrst, 'reload schema'");
      await client.query('commit');
      console.log('Centro de Calidad V2: migración aditiva y permisos privados verificados.');
    } catch (error) { await client.query('rollback'); throw error; }
  } finally { await client.end().catch(() => {}); }
}

if (require.main === module) main().catch(error => {
  console.error(`Migración V2 detenida [${error.code || 'VALIDATION_FAILED'}]: ${error.message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[conexión oculta]')}`);
  process.exitCode = 1;
});
