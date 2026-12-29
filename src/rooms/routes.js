const express=require('express');
const multer=require('multer');
const {requireAuth}=require('../middlewares/auth.middleware');
const {authorizePermission}=require('../middlewares/role.middleware');
const {createService}=require('./service');
const AppError=require('../utils/AppError');
const D=require('./domain');
const sharp=require('sharp');
const mail=require('./notifications');
function createRouter({service=createService(),authentication=requireAuth,authorization=authorizePermission('rooms.manage'),schedule=String(process.env.DATA_MODE||'offline')==='supabase',allowOffline=process.env.PILOT_MODE==='true'}={}){
  const router=express.Router(),attempts=new Map();
  const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5242880,files:1,fields:12}});
  const notify=async send=>{try{return await send();}catch(error){console.error('Rooms mail:',error.message);return false;}};
  router.use((req,res,next)=>{res.set('Cache-Control','no-store');res.set('Referrer-Policy','no-referrer');if(String(process.env.DATA_MODE||'offline')!=='supabase'&&!allowOffline)return next(new AppError('Reserva de Ambientes requiere PostgreSQL.',503));next();});
  function throttle(req,res,next){const now=Date.now(),key=req.ip||req.socket.remoteAddress||'unknown',item=attempts.get(key)||{count:0,until:now+900000};if(item.until<now){item.count=0;item.until=now+900000;}item.count++;attempts.set(key,item);if(attempts.size>10000)for(const [id,value] of attempts)if(value.until<now)attempts.delete(id);if(item.count>120)return next(new AppError('Demasiadas solicitudes. Intenta más tarde.',429));next();}
  router.get('/public/rooms',throttle,wrap(async(req,res)=>res.json({rooms:await service.catalog()})));
  router.get('/public/rooms/:id/photo',throttle,wrap(async(req,res)=>{const photo=await service.photo(req.params.id);res.set('Cache-Control','public, max-age=3600');res.set('X-Content-Type-Options','nosniff');res.set('Content-Type',photo.type);res.end(Buffer.from(photo.bytes));}));
  router.get('/public/availability',throttle,wrap(async(req,res)=>res.json(await service.availability(req.query.room,req.query.from,req.query.days||7))));
  router.post('/public/bookings',throttle,wrap(async(req,res)=>{if(req.body?.website)throw new AppError('No se pudo procesar la solicitud.',400);const result=await service.create(req.body,req.ip);const email_sent=await notify(()=>mail.booking(String(req.body.email).trim().toLowerCase(),result.booking,result.token));res.status(201).json({booking:result.booking,cancel_url:`/reservar-ambiente/cancelar#token=${encodeURIComponent(result.token)}`,email_sent});}));
  router.post('/public/cancellation/details',throttle,wrap(async(req,res)=>res.json(await service.cancellationDetails(req.body?.token))));
  router.post('/public/cancellation',throttle,wrap(async(req,res)=>{const result=await service.cancel(req.body?.token);const email_sent=await notify(()=>mail.change(result.recipient,result.booking,'cancel'));res.json({booking:result.booking,email_sent});}));
  router.use('/admin',authentication,authorization);
  router.get('/admin/rooms',wrap(async(req,res)=>res.json({rooms:await service.current()})));
  router.put('/admin/rooms/:id',wrap(async(req,res)=>res.json(await service.configure(req.params.id,req.body,req.user.id))));
  router.put('/admin/rooms/:id/photo',upload.single('photo'),wrap(async(req,res)=>{if(!req.file||!['image/png','image/jpeg','image/webp'].includes(req.file.mimetype))throw new AppError('Selecciona una imagen PNG, JPG o WebP de hasta 5 MB.',400);let bytes;try{bytes=await sharp(req.file.buffer,{limitInputPixels:20000000}).rotate().resize(1600,900,{fit:'contain',background:'#e5edf5',withoutEnlargement:true}).webp({quality:80}).toBuffer();}catch{throw new AppError('La imagen no se pudo procesar.',400);}res.json(await service.setPhoto(req.params.id,bytes,req.user.id));}));
  router.get('/admin/calendar',wrap(async(req,res)=>{await service.finishPast();res.json(await service.calendar(req.query));}));
  router.get('/admin/dashboard',wrap(async(req,res)=>{await service.finishPast();res.json(await service.dashboard(req.query));}));
  router.get('/admin/export',wrap(async(req,res)=>{const bytes=await service.exportHistory(req.query);res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('historial-reserva-ambientes.xlsx').send(Buffer.from(bytes));}));
  router.get('/admin/bookings/:id',wrap(async(req,res)=>res.json(await service.detail(req.params.id))));
  router.post('/admin/bookings',wrap(async(req,res)=>res.status(201).json(await service.create(req.body,req.ip,{actor:req.user.id,admin:true}))));
  router.patch('/admin/bookings/:id',wrap(async(req,res)=>{const booking=await service.updateBooking(req.params.id,req.body,req.user.id);const details={code:booking.code,date:D.localDay(booking.starts_at),start:D.localClock(booking.starts_at),end:D.localClock(booking.ends_at),status:booking.status};const email_sent=req.body.action==='note'?false:await notify(()=>mail.change(booking.email,details,req.body.action));res.json({...booking,email_sent});}));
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
