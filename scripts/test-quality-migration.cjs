const assert=require('node:assert/strict'),{PGlite}=require('@electric-sql/pglite'),fs=require('node:fs');
const runner=require('./quality-migrate.cjs');
(async()=>{
 const pg=new PGlite();
 const client={query:async(text,values)=>{if(values?.length)return pg.query(text,values);const results=await pg.exec(text);return results.at(-1)||{rows:[]};}};
 try{
  const tls=runner.clientConfig('postgresql://postgres:local@db.testref.supabase.co/postgres?sslmode=require');
  assert.equal(tls.ssl.rejectUnauthorized,true);assert.equal(new URL(tls.connectionString).searchParams.has('sslmode'),false);
  const cert=new(require('node:crypto').X509Certificate)(tls.ssl.ca.at(-1));
  assert.equal(cert.fingerprint256,'80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA');
  runner.verifyClientTls({connection:{stream:{encrypted:true,authorized:true}}});
  for(const stream of [undefined,{}, {encrypted:false,authorized:true}, {encrypted:true,authorized:false}]){
   assert.throws(()=>runner.verifyClientTls({connection:{stream}}),e=>e.code==='QUALITY_TLS');
  }
  assert.throws(()=>runner.verifyClientTls({}),e=>e.code==='QUALITY_TLS');
  runner.sameProject('postgresql://postgres:local@db.testref.supabase.co/postgres','https://testref.supabase.co');
  runner.sameProject('postgresql://postgres.testref:local@aws-0.pooler.supabase.com/postgres','https://testref.supabase.co');
  assert.throws(()=>runner.sameProject('postgresql://postgres:local@db.other.supabase.co/postgres','https://testref.supabase.co'),e=>e.code==='QUALITY_TARGET');
  await pg.exec('create role anon;create role authenticated;create role service_role bypassrls;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])');
  await pg.exec(require('./supabase/prepare.cjs').schema());
  await runner.validate(client);
  assert.equal((await pg.query("select count(*) n from pg_namespace where nspname like 'quality_validate_%'")).rows[0].n,0);
  assert.equal((await pg.query("select count(*) n from pg_tables where tablename like 'quality_%'")).rows[0].n,0);
  await runner.migrate(client);await runner.migrate(client);await runner.inspect(client,'public');
  assert.equal((await pg.query("select public from storage.buckets where id='certificados-privados'")).rows[0].public,false);
  assert.equal((await pg.query('select count(*) n from quality_alerts')).rows[0].n,0);
  assert.ok((await pg.query("select column_name from information_schema.columns where table_name='quality_alerts' and column_name='intake_metrics'")).rows.length);
  assert.equal((await pg.query('select count(*) n from usuarios')).rows[0].n,0);
  assert.equal((await pg.query('select count(*) n from roles')).rows[0].n,5);
  assert.equal((await pg.query('select count(*) n from lms_permisos')).rows[0].n,28);
  assert.equal(JSON.parse(fs.readFileSync('railway.json')).deploy.preDeployCommand[0],'node scripts/quality-migrate.cjs');
  console.log('PASS Railway pre-deploy: isolated rollback, additive migration, repeatability, private grants, zero fixture records');
 }finally{await pg.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
