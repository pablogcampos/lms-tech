const express=require('express');
const multer=require('multer');
const {requireAuth}=require('../middlewares/auth.middleware');
const {authorizePermission}=require('../middlewares/role.middleware');
const {createService}=require('./service');
const AppError=require('../utils/AppError');
const D=require('./domain');
function createRouter({service=createService(),authentication=requireAuth,authorization=authorizePermission('rooms.manage'),schedule=String(process.env.DATA_MODE||'offline')==='supabase',allowOffline=false}={}){
  const router=express.Router(),attempts=new Map();
  const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5242880,files:1,fields:12}});
  router.use((req,res,next)=>{res.set('Cache-Control','no-store');res.set('Referrer-Policy','no-referrer');if(String(process.env.DATA_MODE||'offline')!=='supabase'&&!allowOffline)return next(new AppError('Reserva de Ambientes requiere PostgreSQL.',503));next();});
  function throttle(req,res,next){const now=Date.now(),key=req.ip||req.socket.remoteAddress||'unknown',item=attempts.get(key)||{count:0,until:now+900000};if(item.until<now){item.count=0;item.until=now+900000;}item.count++;attempts.set(key,item);if(attempts.size>10000)for(const [id,value] of attempts)if(value.until<now)attempts.delete(id);if(item.count>120)return next(new AppError('Demasiadas solicitudes. Intenta más tarde.',429));next();}
  router.get('/public/rooms',throttle,wrap(async(req,res)=>res.json({rooms:await service.catalog()})));
  router.get('/public/availability',throttle,wrap(async(req,res)=>res.json(await service.availability(req.query.room,req.query.from,req.query.days||7))));
  router.post('/public/bookings',throttle,wrap(async(req,res)=>{if(req.body?.website)throw new AppError('No se pudo procesar la solicitud.',400);const result=await service.create(req.body,req.ip);res.status(201).json({booking:result.booking,cancel_url:`/reservar-ambiente/cancelar#token=${encodeURIComponent(result.token)}`,email_sent:false});}));
  router.post('/public/cancellation/details',throttle,wrap(async(req,res)=>res.json(await service.cancellationDetails(req.body?.token))));
  router.post('/public/cancellation',throttle,wrap(async(req,res)=>res.json(await service.cancel(req.body?.token))));
  router.use('/admin',authentication,authorization);
  router.get('/admin/rooms',wrap(async(req,res)=>res.json({rooms:await service.current()})));
  router.put('/admin/rooms/:id',wrap(async(req,res)=>res.json(await service.configure(req.params.id,req.body,req.user.id))));
  router.get('/admin/calendar',wrap(async(req,res)=>{await service.finishPast();res.json(await service.calendar(req.query));}));
  router.get('/admin/dashboard',wrap(async(req,res)=>{await service.finishPast();res.json(await service.dashboard(req.query));}));
  router.get('/admin/export',wrap(async(req,res)=>{const bytes=await service.exportHistory(req.query);res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('historial-reserva-ambientes.xlsx').send(Buffer.from(bytes));}));
  router.get('/admin/bookings/:id',wrap(async(req,res)=>res.json(await service.detail(req.params.id))));
  router.post('/admin/bookings',wrap(async(req,res)=>res.status(201).json(await service.create(req.body,req.ip,{actor:req.user.id,admin:true}))));
  router.patch('/admin/bookings/:id',wrap(async(req,res)=>res.json(await service.updateBooking(req.params.id,req.body,req.user.id))));
  router.post('/admin/blocks',wrap(async(req,res)=>res.status(201).json(await service.block(req.body,req.user.id))));
  router.delete('/admin/blocks/:id',wrap(async(req,res)=>res.json(await service.unblock(req.params.id,req.user.id))));
  router.post('/admin/series',wrap(async(req,res)=>res.status(201).json(await service.series(req.body,req.user.id))));
  router.post('/admin/incidents',upload.single('evidence'),wrap(async(req,res)=>res.status(201).json(await service.addIncident(req.body,req.file,req.user.id))));
  router.patch('/admin/incidents/:id',wrap(async(req,res)=>res.json(await service.updateIncident(req.params.id,req.body,req.user.id))));
  router.get('/admin/incidents/:id/evidence',wrap(async(req,res)=>{const file=await service.evidence(req.params.id);res.set('X-Content-Type-Options','nosniff');res.type(file.evidence_type).attachment(file.evidence_name||'evidencia').send(file.evidence_bytes);}));
  router.use((error,req,res,next)=>{const status=error.statusCode||(error instanceof multer.MulterError?400:500);if(status>=500)console.error('Rooms:',error.code||error.message);res.status(status).json({message:error.isOperational?error.message:error instanceof multer.MulterError?'La evidencia supera el límite de 5 MB.':'No se pudo completar la operación. Intenta nuevamente.'});});
  if(schedule){const timer=setInterval(()=>service.finishPast().catch(error=>console.error('Rooms finalizer:',error.code||error.message)),60000);timer.unref?.();}
  return router;
}
module.exports={createRouter};
