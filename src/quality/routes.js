const express=require('express'),jwt=require('jsonwebtoken'),multer=require('multer');
const {createService}=require('./service'),D=require('./domain');
function createRouter({db=require('../config/supabase'),auth=require('../services/auth.service'),users=require('../services/usuarios.service')}={}) {
 const router=express.Router(),service=createService(db),attempts=new Map();
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:5,fields:5,fieldSize:20000}});
 const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
 router.use((req,res,next)=>{res.set('Cache-Control','no-store');if(db.isLocalDatabase)return res.status(503).json({message:'Centro de Calidad requiere la migración PostgreSQL de un entorno de pruebas o producción.'});next();});
 router.post('/login',wrap(async(req,res)=>{
  const now=Date.now(),key=req.ip;for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);
  const current=attempts.get(key)||{count:0,until:now+600000};if(++current.count>10)D.fail('Demasiados intentos. Espera 10 minutos.',429);attempts.set(key,current);
  const session=await auth.login({usuario:D.text(req.body.usuario,'usuario',150),password:D.text(req.body.password,'contraseña',200)});
  const user=await users.getUsuarioWithPasswordById(session.usuario.id),actor=await service.actor(user);
  attempts.delete(key);await service.audit(actor,'login','quality');
  res.json({token:jwt.sign({id:user.id,method:'password'},process.env.JWT_SECRET,{audience:'quality',expiresIn:'4h'}),actor});
 }));
 router.use((req,res,next)=>{(async()=>{
  let decoded;try{decoded=jwt.verify(String(req.headers.authorization||'').replace(/^Bearer /,''),process.env.JWT_SECRET,{audience:'quality'});}catch{D.fail('Inicia sesión con usuario y contraseña para acceder a Calidad',401);}
  if(decoded.method!=='password'||decoded.dniAccess)D.fail('Sesión de Calidad requerida',401);
  req.actor=await service.actor(await users.getUsuarioWithPasswordById(decoded.id));next();
 })().catch(next);});
 const input=req=>{try{const data=JSON.parse(req.body.data||'{}');if(!data||typeof data!=='object'||Array.isArray(data))throw Error();return data;}catch{D.fail('Formulario inválido');}};
 router.get('/me',wrap(async(req,res)=>res.json({actor:req.actor,...await service.catalogs(req.actor)})));
 router.get('/configuration',wrap(async(req,res)=>res.json(await service.configuration(req.actor))));
 router.put('/configuration/:kind',wrap(async(req,res)=>res.json(await service.configure(req.actor,req.params.kind,req.body))));
 router.get('/dashboard',wrap(async(req,res)=>res.json(await service.dashboard(req.actor,req.query))));
 router.get('/alerts',wrap(async(req,res)=>res.json(await service.list(req.actor,req.query))));
 router.post('/alerts/check',wrap(async(req,res)=>res.json(await service.duplicate(req.actor,req.body))));
 router.get('/alerts/export',wrap(async(req,res)=>{res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('alertas-calidad.xlsx').send(Buffer.from(await service.exportAlerts(req.actor,req.query)));}));
 router.get('/alerts/:id',wrap(async(req,res)=>res.json(await service.get(req.actor,req.params.id))));
 router.post('/alerts',upload.array('evidence',5),wrap(async(req,res)=>res.status(201).json(await service.create(req.actor,input(req),req.files||[]))));
 router.post('/alerts/:id/followup',upload.array('evidence',5),wrap(async(req,res)=>res.json(await service.follow(req.actor,req.params.id,input(req),req.files||[]))));
 router.get('/evidence/:id',wrap(async(req,res)=>{const f=await service.evidence(req.actor,req.params.id);res.set('X-Content-Type-Options','nosniff').type('image/png').attachment(f.filename).send(f.bytes);}));
 router.post('/advisors/import-preview',upload.single('file'),wrap(async(req,res)=>res.json(await service.importPreview(req.actor,req.file))));
 router.post('/advisors/import',upload.single('file'),wrap(async(req,res)=>res.json(await service.importAdvisors(req.actor,req.file))));
 router.use('/v2',require('./v2-routes').createV2Router(db,service));
 router.use((error,req,res,next)=>res.status(error.statusCode||(error instanceof multer.MulterError?400:500)).json({message:error.isOperational?error.message:error instanceof multer.MulterError?'Archivo demasiado grande o demasiadas evidencias':'No se pudo completar la operación. Intenta nuevamente.'}));
 return router;
}
module.exports={createRouter};
