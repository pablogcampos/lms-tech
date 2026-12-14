const { Router } = require('express');

const { requireAuth } = require('../middlewares/auth.middleware');
const { authorizeRoles,authorizePermission } = require('../middlewares/role.middleware');
const {filterReport}=require('../services/access-scope.service');
const asyncHandler = require('../utils/asyncHandler');
const estudianteService = require('../services/estudiante.service');

const router = Router();

const buildPlaceholderDashboard = (tipo) => ({
  cursosAsignados: 0,
  cursosCompletados: 0,
  cursosPendientes: 0,
  horasCapacitacion: 0,
  certificadosObtenidos: 0,
  notaPromedio: 0,
  rankingPersonal: 0,
  avanceGeneral: 0,
  tipo,
});

router.use(requireAuth);

async function realDashboard(tipo,actor){
 const report=filterReport(await require('../services/learning-workspace.service').reports(),actor);
 const students=report.students;
 const sum=key=>students.reduce((n,s)=>n+Number(s[key]||0),0);
 const grades=report.evaluations.filter(e=>Number.isFinite(Number(e.porcentaje)));
 return {...buildPlaceholderDashboard(tipo),cursosAsignados:sum('cursos'),cursosCompletados:sum('completados'),cursosPendientes:sum('cursos')-sum('completados'),horasCapacitacion:sum('horas'),certificadosObtenidos:sum('certificados'),avanceGeneral:students.length?Math.round(sum('avance')/students.length):0,notaPromedio:grades.length?Math.round(grades.reduce((n,e)=>n+Number(e.porcentaje),0)/grades.length):0};
}

router.get('/general', asyncHandler(async (req, res) => {
  const isStudent = req.user.rol && req.user.rol.nombre === 'Estudiante';
  res.json({
    ok: true,
    data: isStudent ? await estudianteService.getDashboard(req.user.id) : await realDashboard('general',req.user),
  });
}));

router.get('/capacitacion', authorizePermission('reports.read'), asyncHandler(async (req, res) => {
  res.json({
    ok: true,
    data: await realDashboard('capacitacion',req.user),
  });
}));

router.get('/calidad', authorizePermission('reports.read'), asyncHandler(async (req, res) => {
  res.json({
    ok: true,
    data: await realDashboard('calidad',req.user),
  });
}));

router.get('/desarrollo', authorizePermission('reports.read'), asyncHandler(async (req, res) => {
  res.json({
    ok: true,
    data: await realDashboard('desarrollo',req.user),
  });
}));

router.get('/retencion', authorizePermission('reports.read'), asyncHandler(async (req, res) => {
  res.json({
    ok: true,
    data: await realDashboard('retencion',req.user),
  });
}));

module.exports = router;
