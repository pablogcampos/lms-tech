const assert=require('node:assert/strict'),{PGlite}=require('@electric-sql/pglite'),fs=require('node:fs');
const runner=require('./quality-migrate.cjs');
(async()=>{
 const pg=new PGlite();
 const client={query:async(text,values)=>{if(values?.length)return pg.query(text,values);const results=await pg.exec(text);return results.at(-1)||{rows:[]};}};
 try{
  runner.sameProject('postgresql://postgres:local@db.testref.supabase.co/postgres','https://testref.supabase.co');
  runner.sameProject('postgresql://postgres.testref:local@aws-0.pooler.supabase.com/postgres','https://testref.supabase.co');
  assert.throws(()=>runner.sameProject('postgresql://postgres:local@db.other.supabase.co/postgres','https://testref.supabase.co'),e=>e.code==='QUALITY_TARGET');
  await pg.exec('create role anon;create role authenticated;create role service_role bypassrls;create table roles(id bigserial primary key,nombre text unique,descripcion text);create table usuarios(id bigserial primary key)');
  await runner.validate(client);
  assert.equal((await pg.query("select count(*) n from pg_namespace where nspname like 'quality_validate_%'")).rows[0].n,0);
  assert.equal((await pg.query("select count(*) n from pg_tables where tablename like 'quality_%'")).rows[0].n,0);
  await runner.migrate(client);await runner.migrate(client);await runner.inspect(client,'public');
  assert.equal((await pg.query('select count(*) n from quality_alerts')).rows[0].n,0);
  assert.equal((await pg.query('select count(*) n from usuarios')).rows[0].n,0);
  assert.equal((await pg.query('select count(*) n from roles')).rows[0].n,3);
  assert.equal(JSON.parse(fs.readFileSync('railway.json')).deploy.preDeployCommand[0],'node scripts/quality-migrate.cjs');
  console.log('PASS Railway pre-deploy: isolated rollback, additive migration, repeatability, private grants, zero fixture records');
 }finally{await pg.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
