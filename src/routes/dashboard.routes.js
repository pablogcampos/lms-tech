const { Router } = require('express');

const { requireAuth } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');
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

async function realDashboard(tipo){
 const report=await require('../services/learning-workspace.service').reports();
 const students=report.students;
 const sum=key=>students.reduce((n,s)=>n+Number(s[key]||0),0);
 const grades=report.evaluations.filter(e=>Number.isFinite(Number(e.porcentaje)));
 return {...buildPlaceholderDashboard(tipo),cursosAsignados:sum('cursos'),cursosCompletados:sum('completados'),cursosPendientes:sum('cursos')-sum('completados'),horasCapacitacion:sum('horas'),certificadosObtenidos:sum('certificados'),avanceGeneral:students.length?Math.round(sum('avance')/students.length):0,notaPromedio:grades.length?Math.round(grades.reduce((n,e)=>n+Number(e.porcentaje),0)/grades.length):0};
}

router.get('/general', asyncHandler(async (req, res) => {
  const isStudent = req.user.rol && req.user.rol.nombre === 'Estudiante';
  res.json({
    ok: true,
    data: isStudent ? await estudianteService.getDashboard(req.user.id) : await realDashboard('general'),
  });
}));

router.get('/capacitacion', authorizeRoles('Administrador', 'Analista', 'Instructor'), asyncHandler(async (req, res) => {
  res.json({
    ok: true,
    data: await realDashboard('capacitacion'),
  });
}));

router.get('/calidad', authorizeRoles('Administrador', 'Analista'), asyncHandler(async (req, res) => {
  res.json({
    ok: true,
    data: await realDashboard('calidad'),
  });
}));

router.get('/desarrollo', authorizeRoles('Administrador', 'Analista'), asyncHandler(async (req, res) => {
  res.json({
    ok: true,
    data: await realDashboard('desarrollo'),
  });
}));

router.get('/retencion', authorizeRoles('Administrador', 'Analista'), asyncHandler(async (req, res) => {
  res.json({
    ok: true,
    data: await realDashboard('retencion'),
  });
}));

module.exports = router;
