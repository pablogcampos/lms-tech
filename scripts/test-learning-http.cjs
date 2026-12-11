const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict'),{spawn}=require('child_process'),jwt=require('jsonwebtoken');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'techcenter-http-')),port=30000+Math.floor(Math.random()*20000),secret='isolated-test-'+Date.now();
process.env.LOCAL_DATABASE_FILE=path.join(dir,'db.json');
const db=require('../src/config/local-database');
let server;
(async()=>{
 await db.from('usuarios').insert([{id:2,usuario:'learner',Nombres:'Test',Estado:'Activo',rol_id:3},{id:3,usuario:'other',Nombres:'Other',Estado:'Activo',rol_id:3}]);
 server=spawn(process.execPath,['src/server.js'],{env:{...process.env,PORT:String(port),DATA_MODE:'offline',JWT_SECRET:secret,LEARNING_WORKSPACE_FILE:path.join(dir,'workspace.json'),GROQ_API_KEY:''},stdio:['ignore','pipe','pipe'],windowsHide:true});
 let serverOutput='';server.stdout.on('data',chunk=>serverOutput+=chunk);server.stderr.on('data',chunk=>serverOutput+=chunk);
 const root='http://127.0.0.1:'+port;
 for(let i=0;i<50;i++){try{if((await fetch(root+'/api/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const token=user=>jwt.sign({id:user},secret,{expiresIn:'2m'});
 async function request(url,user=1,method='GET',body){return fetch(root+url,{method,headers:{Authorization:'Bearer '+token(user),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined});}
 async function api(url,user,method,body){const response=await request(url,user,method,body),json=await response.json();assert(response.ok,JSON.stringify(json));return json.data;}
 const course=await api('/api/cursos',1,'POST',{nombre:'Curso creado desde administración',estado:'Borrador',categoria:'Inducción',campana_area:'Formación',descripcion_corta:'Curso de prueba aislada'});
 const module=await api('/api/modulos',1,'POST',{curso_id:course.id,nombre:'Módulo inicial',estado:'Publicado'});
 const lesson=await api('/api/lecciones',1,'POST',{modulo_id:module.id,titulo:'Contenido de bienvenida',tipo_contenido:'Texto',contenido_texto:'Contenido educativo',estado:'Publicado',tiempo_estimado_min:5});
 const htmlLesson=await api('/api/lecciones',1,'POST',{modulo_id:module.id,titulo:'Contenido HTML',tipo_contenido:'HTML',contenido_html:'<p>Aprende aquí</p><script>alert(1)</script>',estado:'Publicado'});
 assert(!htmlLesson.contenido_html.includes('<script>'));
 await api('/api/lecciones',1,'POST',{modulo_id:module.id,titulo:'Enlace de referencia',tipo_contenido:'URL',url_externa:'https://example.com',estado:'Publicado'});
 const resource=new FormData();resource.append('archivo',new Blob(['%PDF-resource'],{type:'application/pdf'}),'material.pdf');resource.append('curso_id',course.id);resource.append('modulo_id',module.id);
 const material=await api('/api/lecciones/'+lesson.id+'/archivo',1,'POST',resource);
 assert.equal(await (await fetch(root+material.url)).text(),'%PDF-resource');
 const quiz=await api('/api/evaluaciones',1,'POST',{curso_id:course.id,titulo:'Evaluación final',estado:'Publicada',ubicacion:'FinCurso',preguntas:[{enunciado:'Selecciona la respuesta correcta',tipo:'OpcionUnica',puntaje:1,opciones:[{texto:'A',es_correcta:true},{texto:'B',es_correcta:false}]}]});
 assert.equal(quiz.preguntas.length,1);
 await api('/api/cursos/'+course.id+'/asignaciones',1,'PUT',{usuario_ids:[2]});
 await api('/api/cursos/'+course.id,1,'PUT',{...course,estado:'Publicado'});
 const published=await api('/api/cursos/'+course.id+'/aprender',2);
 assert.equal(published.modulos[0].lecciones.length,3);assert.equal(published.actividades.length,1);
 assert.equal((await request('/api/cursos',2,'POST',{nombre:'No permitido',estado:'Publicado'})).status,403);
 console.log('PASS HTTP authoring: course, module, text/HTML/URL, attachment storage, evaluation, publishing and student assignment.');
 const task=await api('/api/learning/tasks/2',1,'POST',{title:'HTTP task',instructions:'Write a response',reward:40});
 const upload=new FormData();upload.append('archivo',new Blob(['%PDF-test'],{type:'application/pdf'}),'test.pdf');
 const file=await api('/api/learning/tasks/'+task.id+'/file',2,'POST',upload);
 assert.equal((await request('/api/learning/files/'+file.id,3)).status,404);
 assert.equal(await (await request('/api/learning/files/'+file.id,2)).text(),'%PDF-test');
 const sub=await api('/api/learning/tasks/'+task.id+'/submit',2,'POST',{answer:'My answer'});
 assert.equal((await request('/api/learning/submissions/'+sub.id,2,'PUT',{status:'Aprobado',feedback:'Cheat'})).status,403);
 await api('/api/learning/submissions/'+sub.id,1,'PUT',{status:'Aprobado',feedback:'Correct'});
 assert.equal((await api('/api/learning/me',2)).balance,40);
 assert.equal((await api('/api/learning/me',2)).balance,40);
 const ticket=await api('/api/learning/tickets',2,'POST',{message:'Help'});await api('/api/learning/tickets/'+ticket.id,1,'PUT',{reply:'Answered'});
 assert.equal((await api('/api/learning/me',2)).tickets[0].reply,'Answered');
 const answer=await api('/api/ai/chat',2,'POST',{message:'Quiero practicar una llamada'});assert.equal(answer.generative,false);
 assert.equal((await api('/api/learning/me',2)).messages.length,2);
 assert.equal((await request('/api/learning/manage',2)).status,403);
 assert.equal((await fetch(root+'/api/learning/me')).status,401);
 console.log('PASS HTTP: assignment, private file upload/download, submission, staff approval, persistent rewards, support replies, local practice history and role restrictions.');
})().catch(e=>{console.error(e,server?.exitCode!==null?serverOutput:'');process.exitCode=1;}).finally(async()=>{if(server){server.kill();if(server.exitCode===null)await new Promise(resolve=>server.once('exit',resolve));}fs.rmSync(dir,{recursive:true,force:true});});
