const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const pg = new PGlite();
  try {
    await pg.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])');
    await pg.exec(require('./supabase/prepare.cjs').schema());
    const migration = fs.readFileSync('migrations/022_html_tracking.sql', 'utf8');
    await pg.exec(migration);
    await pg.exec(migration);
    await pg.exec("insert into usuarios(id,usuario) values(100,'html-test'); insert into cursos(id,nombre,estado) values(100,'HTML','Publicado'); insert into modulos(id,curso_id,nombre,estado) values(100,100,'Módulo','Publicado'); insert into lecciones(id,modulo_id,titulo,tipo_contenido,estado,html_min_visible_seconds) values(100,100,'Genially','HTML','Publicado',60)");
    await pg.exec(migration);
    assert.equal((await pg.query('select html_min_visible_seconds from lecciones where id=100')).rows[0].html_min_visible_seconds,0);
    const session1 = '11111111-1111-4111-8111-111111111111';
    const session2 = '22222222-2222-4222-8222-222222222222';
    const sync = async (session, event) => (await pg.query('select (public.html_tracking_sync($1,$2,$3,$4)).*', [100,100,session,event])).rows[0];
    const started = await sync(session1, 'start');
    assert.ok(started.first_access_at && started.last_access_at);
    assert.equal(started.visible_seconds, 0);
    await pg.exec("update html_step_tracking set last_tick_at=clock_timestamp()-interval '8 seconds' where usuario_id=100");
    assert.equal((await sync(session1, 'tick')).visible_seconds, 8);
    await sync(session2, 'start');
    await pg.exec("update html_step_tracking set last_tick_at=clock_timestamp()-interval '20 seconds' where usuario_id=100");
    assert.equal((await sync(session1, 'tick')).visible_seconds, 8, 'an old tab cannot add time');
    assert.equal((await sync(session2, 'tick')).visible_seconds, 23, 'a heartbeat is capped at 15 seconds');
    assert.equal((await sync(session2, 'stop')).active_session_id, null);
    assert.equal((await sync(session2, 'tick')).visible_seconds, 23, 'stopped sessions cannot add time');
    await pg.exec("update html_step_tracking set visible_seconds=0, fractional_seconds=0 where usuario_id=100");
    await sync(session1, 'start');
    for (let i = 0; i < 60; i++) {
      await pg.exec("update html_step_tracking set last_tick_at=clock_timestamp()-interval '4.9 seconds' where usuario_id=100");
      await sync(session1, 'tick');
    }
    const nearMinimum = (await pg.query('select visible_seconds from html_step_tracking where usuario_id=100')).rows[0].visible_seconds;
    assert.ok(nearMinimum >= 294 && nearMinimum <= 295, 'fractional seconds must carry over across heartbeats');
    await pg.exec("update html_step_tracking set last_tick_at=clock_timestamp()-interval '6 seconds' where usuario_id=100");
    assert.ok((await sync(session1, 'tick')).visible_seconds >= 300, 'five visible minutes must satisfy a five-minute minimum');
    const rights = (await pg.query("select has_function_privilege('anon','public.html_tracking_sync(bigint,bigint,uuid,text)','EXECUTE') anon,has_function_privilege('service_role','public.html_tracking_sync(bigint,bigint,uuid,text)','EXECUTE') service")).rows[0];
    assert.deepEqual(rights, { anon: false, service: true });
    console.log('PASS HTML tracking SQL: repeatable migration, timestamps, session takeover, capped heartbeat, stop and private RPC');
  } finally { await pg.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
