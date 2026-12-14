const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const jwt=require('jsonwebtoken');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'lms-rbac-'));
const databasePath=path.join(directory,'db.json');
const port=30000+Math.floor(Math.random()*20000),secret='identity-test-secret';
const server=spawn(process.execPath,['src/server.js'],{cwd:path.join(__dirname,'..'),
  env:{...process.env,DATA_MODE:'offline',PORT:String(port),JWT_SECRET:secret,LOCAL_DATABASE_FILE:databasePath},stdio:['ignore','pipe','pipe']});
let serverError='';server.stderr.on('data',(chunk)=>{serverError+=chunk.toString();});
const token=(id)=>jwt.sign({id},secret,{expiresIn:'1h'});
async function request(url,method='GET',body,id=1){
  const response=await fetch(`http://127.0.0.1:${port}${url}`,{method,headers:{'Content-Type':'application/json',...(id?{Authorization:`Bearer ${token(id)}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,body:await response.json()};
}
(async()=>{
  for(let index=0;index<100;index++){
    try{const health=await request('/api/health','GET',undefined,null);if(health.status===200)break;}catch{}
    if(server.exitCode!==null)throw new Error(`Servidor no inició: ${serverError}`);
    await new Promise((resolve)=>setTimeout(resolve,100));
  }
  const campaign=await request('/api/identity/catalogs/campaigns','POST',{nombre:'Movistar'});
  assert.equal(campaign.status,201,JSON.stringify(campaign.body));
  const created=await request('/api/usuarios','POST',{DNI:'12345678',Nombres:'Ana',apellidos:'Pérez',Campaña:'Movistar',grupo:'A',perfil_laboral_id:1});
  assert.equal(created.status,201,JSON.stringify(created.body));
  const userId=created.body.data.id;
  const academic=JSON.parse(fs.readFileSync(databasePath,'utf8'));
  academic.curso_asignaciones.push({id:1,usuario_id:userId,curso_id:1,estado:'Asignado'});
  academic.progreso_lecciones.push({id:1,usuario_id:userId,leccion_id:1,completado:true});
  academic.certificados.push({id:1,usuario_id:userId,curso_id:1,codigo:'CERT-PRESERVADO'});
  fs.writeFileSync(databasePath,JSON.stringify(academic));
  const before=await request('/api/usuarios/import/duplicates','POST',{rol:'Trainer',dnis:['12345678']});
  assert.equal(before.status,200);assert.deepEqual(before.body.data.duplicados,[]);
  assert.equal(before.body.data.existentes[0].id,userId);
  const row={DNI:'12345678',Nombres:'Ana',apellidos:'Pérez',Campaña:'Movistar',perfil_laboral:'Asesor comercial',rol:'Trainer'};
  assert.equal((await request('/api/usuarios/import','POST',{rol:'Trainer',usuarios:[row]})).status,409);
  const imported=await request('/api/usuarios/import','POST',{rol:'Trainer',usuarios:[row],confirm_existing:true,confirm_privileged:true});
  assert.equal(imported.status,201,JSON.stringify(imported.body));
  assert.equal(imported.body.data.creados,0);
  assert.equal(imported.body.data.roles_agregados,1);
  assert.equal(imported.body.data.credenciales.length,1);
  assert.equal(imported.body.data.credenciales[0].DNI,'12345678');
  const temporaryPassword=imported.body.data.credenciales[0].temporary_password;
  assert.equal((await request('/api/auth/login','POST',{usuario:'dni_12345678',password:temporaryPassword},null)).status,200);
  const newManager=await request('/api/usuarios/import','POST',{rol:'Moderador',usuarios:[{DNI:'33333333',Nombres:'Celia',Campaña:'Movistar',rol:'Moderador'}],confirm_privileged:true});
  assert.equal(newManager.status,201,JSON.stringify(newManager.body));
  assert.equal(newManager.body.data.credenciales.length,1);
  assert.equal((await request('/api/auth/login','POST',{usuario:'dni_33333333',password:newManager.body.data.credenciales[0].temporary_password},null)).status,200);
  const users=(await request('/api/usuarios')).body.data;
  const student=users.find((user)=>user.id===userId);
  assert.equal(users.filter((user)=>user.DNI==='12345678').length,1);
  assert.deepEqual(student.roles.map((role)=>role.nombre).sort(),['Estudiante','Trainer']);
  assert.equal(student.dni_access_enabled,true);
  const preserved=JSON.parse(fs.readFileSync(databasePath,'utf8'));
  assert(preserved.progreso_lecciones.some((item)=>item.usuario_id===userId&&item.completado));
  assert(preserved.certificados.some((item)=>item.usuario_id===userId&&item.codigo==='CERT-PRESERVADO'));
  const dniSession=await request('/api/auth/dni','POST',{dni:'12345678'},null);
  assert.equal(dniSession.status,200,JSON.stringify(dniSession.body));
  assert.equal(dniSession.body.usuario.rol.nombre,'Estudiante');
  const deniedAdmin=await fetch(`http://127.0.0.1:${port}/api/usuarios`,{headers:{Authorization:`Bearer ${dniSession.body.token}`}});
  assert.equal(deniedAdmin.status,403);
  assert.equal((await request('/api/usuarios','POST',{DNI:'22222222',Nombres:'Beatriz',Campaña:'Movistar',grupo:'B',perfil_laboral_id:1})).status,201);
  const scopes=await request(`/api/identity/users/${userId}/scopes`,'PUT',{scopes:[{tipo:'campana',valor:'Movistar'},{tipo:'grupo',valor:'A'}]});
  assert.equal(scopes.status,200);
  const trainer=(await request('/api/roles')).body.data.find((role)=>role.nombre==='Trainer');
  for(const key of ['users.read','courses.update'])assert.equal((await request(`/api/identity/roles/${trainer.id}/permissions/${key}`,'PUT',{enabled:true})).status,200);
  const visible=await request('/api/usuarios','GET',undefined,userId);
  assert.equal(visible.status,200);assert.deepEqual(visible.body.data.map((user)=>user.id),[userId]);
  const report=await request('/api/learning/reports','GET',undefined,userId);
  assert.equal(report.status,200,JSON.stringify(report.body));
  assert.deepEqual(report.body.data.students.map((user)=>user.id),[userId]);
  assert.equal((await request('/api/usuarios','POST',{DNI:'87654321',Nombres:'No autorizado',Campaña:'Movistar'},userId)).status,403);
  assert.equal((await request(`/api/identity/roles/${trainer.id}/permissions/users.create`,'PUT',{enabled:true})).status,200);
  assert.equal((await request('/api/usuarios','POST',{DNI:'87654321',Nombres:'Escalada',Campaña:'Movistar',rol_id:1},userId)).status,403);
  const course=await request('/api/cursos','POST',{nombre:'Curso privado',estado:'Borrador'});
  assert.equal(course.status,201,JSON.stringify(course.body));
  const courseId=course.body.data.id;
  assert.equal((await request(`/api/cursos/${courseId}`,'PUT',{nombre:'Intento sin alcance'},userId)).status,403);
  assert.equal((await request(`/api/identity/users/${userId}/scopes`,'PUT',{scopes:[{tipo:'campana',valor:'Movistar'},{tipo:'grupo',valor:'A'},{tipo:'curso',valor:String(courseId)}]})).status,200);
  assert.equal((await request(`/api/cursos/${courseId}`,'PUT',{nombre:'Edición asignada'},userId)).status,200);
  assert.equal((await request('/api/identity/users/1/roles','PUT',{primary_role_id:3,role_ids:[3]})).status,503);
  assert.equal((await request('/api/usuarios/1','PUT',{Estado:'Inactivo'})).status,409);
  console.log('PASS HTTP identity: one account per DNI, import confirmation, multi-role, student-only DNI session, scoped users and courses, denied privilege escalation and last-admin safeguards.');
})().catch((error)=>{console.error(error,serverError);process.exitCode=1;}).finally(()=>{
  server.kill();server.once('exit',()=>fs.rmSync(directory,{recursive:true,force:true}));
});
