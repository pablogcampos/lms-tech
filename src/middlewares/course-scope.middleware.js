const db=require('../services/supabase.service');
const AppError=require('../utils/AppError');
const academic=require('../controllers/academico.controller');
const rbac=require('../services/rbac.service');
const positive=(value)=>Number.isInteger(Number(value))&&Number(value)>0?Number(value):null;
async function moduleCourse(id){
  const result=await db.from('modulos').select('curso_id').eq('id',id).maybeSingle();
  if(result.error)throw new AppError('No se pudo comprobar el módulo',503,result.error.message);
  if(!result.data)throw new AppError('Módulo no encontrado',404);
  return result.data.curso_id;
}
async function lessonCourse(id){
  const result=await db.from('lecciones').select('modulo_id').eq('id',id).maybeSingle();
  if(result.error)throw new AppError('No se pudo comprobar la lección',503,result.error.message);
  if(!result.data)throw new AppError('Lección no encontrada',404);
  return moduleCourse(result.data.modulo_id);
}
const requireModuleCourse=async(req,res,next)=>{
  try{if(req.method==='GET'&&!req.query.curso_id&&rbac.hasRole(req.user,'Administrador'))return next();
    const courseId=req.method==='POST'&&req.path==='/'||req.method==='GET'?positive(req.body.curso_id||req.query.curso_id):await moduleCourse(req.params.id);
    if(!courseId)throw new AppError('Indica el curso',400);
    await academic.assertCourseManager(req.user,courseId);next();}catch(error){next(error);}
};
const requireLessonCourse=async(req,res,next)=>{
  try{if(req.method==='GET'&&!req.query.modulo_id&&rbac.hasRole(req.user,'Administrador'))return next();
    const moduleId=req.method==='POST'&&req.path==='/'||req.method==='GET'?positive(req.body.modulo_id||req.query.modulo_id):null;
    const courseId=moduleId?await moduleCourse(moduleId):await lessonCourse(req.params.id);
    await academic.assertCourseManager(req.user,courseId);next();}catch(error){next(error);}
};
module.exports={requireModuleCourse,requireLessonCourse};
