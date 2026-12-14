const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');

(async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role service_role;
      create table public.roles(id bigserial primary key,nombre text not null unique,descripcion text);
      create table public.usuarios(id bigserial primary key,"DNI" text,"Nombres" text,"Campaña" text,
        "Estado" text not null default 'Activo',rol_id bigint references public.roles(id),
        dni_access_enabled boolean not null default false,requiere_cambio_password boolean not null default false);
      insert into public.roles(nombre) values('Administrador'),('Estudiante'),('Instructor'),('Analista');
      insert into public.usuarios("DNI","Nombres","Campaña",rol_id,dni_access_enabled) values
        ('00000000','Administrador','Central',1,false),
        ('12345678','Estudiante','Movistar',2,true),
        ('12345678','Formador legado','Movistar',3,false);`);
    await db.exec(fs.readFileSync(path.join(__dirname,'..','migrations','20261214_lms_identity_rbac.sql'),'utf8'));
    const users=await db.query('select id,"DNI",perfil_laboral_id from usuarios order by id');
    assert.deepEqual(users.rows.map((user)=>user.id),[1,2,3]);
    assert(users.rows.every((user)=>user.perfil_laboral_id===null));
    assert.equal((await db.query('select count(*)::int as n from usuario_roles')).rows[0].n,3);
    assert.deepEqual((await db.query('select nombre from lms_campanas order by nombre')).rows.map((row)=>row.nombre),['Central','Movistar']);
    const trainer=(await db.query("select id from roles where nombre='Trainer'")).rows[0].id;
    await db.query('select public.lms_set_user_roles($1,$2,$3,$4::bigint[])',[1,2,2,[2,trainer]]);
    const student=(await db.query('select id,rol_id,dni_access_enabled,requiere_cambio_password from usuarios where id=2')).rows[0];
    assert.equal(student.id,2);assert.equal(student.rol_id,2);
    assert.equal(student.dni_access_enabled,false);assert.equal(student.requiere_cambio_password,true);
    await assert.rejects(db.query('select public.lms_set_user_roles($1,$2,$3,$4::bigint[])',[1,1,2,[2]]),/último administrador/);
    await assert.rejects(db.query("update usuarios set \"Estado\"='Inactivo' where id=1"),/último administrador/);
    await assert.rejects(db.query("insert into usuarios(\"DNI\",\"Nombres\",rol_id) values('12345678','Duplicado',2)"),/Ya existe una cuenta/);
    assert.equal((await db.query('select count(*)::int as n from usuarios')).rows[0].n,3);
    console.log('PASS migration: existing IDs and duplicate legacy accounts preserved, roles copied, catalogs seeded, privileged DNI access revoked, last admin and new duplicates blocked.');
  }finally{await db.close();}
})().catch((error)=>{console.error(error);process.exitCode=1;});
