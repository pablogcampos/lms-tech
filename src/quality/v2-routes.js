const express = require('express');
const multer = require('multer');
const { createV2Service } = require('./v2-service');
const D = require('./domain');

function createV2Router(db, legacy) {
  const router = express.Router();
  const service = createV2Service(db);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 5, fields: 5, fieldSize: 100000 } });
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const body = req => {
    try {
      const value = JSON.parse(req.body.data || '{}');
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
      return value;
    } catch { D.fail('Formulario inválido'); }
  };

  router.get('/summary', wrap(async (req, res) => res.json(await service.summary(req.actor, req.query))));
  router.get('/settings', wrap(async (req, res) => res.json(await service.settings(req.actor))));
  router.get('/access', wrap(async (req, res) => res.json(await service.access(req.actor))));
  router.put('/access', wrap(async (req, res) => res.json(await service.setAccess(req.actor, req.body))));
  router.get('/training-needs', wrap(async (req, res) => res.json(await service.trainingNeeds(req.actor))));
  router.put('/settings/:key', wrap(async (req, res) => res.json(await service.updateSetting(req.actor, req.params.key, req.body))));
  router.get('/records', wrap(async (req, res) => res.json(await service.list(req.actor, req.query))));
  router.get('/records/export', wrap(async (req, res) => res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('registros-calidad.xlsx').send(Buffer.from(await service.exportRecords(req.actor, req.query)))));
  router.post('/records', upload.array('evidence', 5), wrap(async (req, res) => res.status(201).json(await service.create(req.actor, body(req), req.files || []))));
  router.get('/records/:id', wrap(async (req, res) => res.json(await service.get(req.actor, req.params.id))));
  router.post('/records/:id/transition', wrap(async (req, res) => res.json(await service.transition(req.actor, req.params.id, req.body))));
  router.post('/records/:id/tasks/:taskId/complete', wrap(async (req, res) => res.json(await service.completeTask(req.actor, req.params.id, req.params.taskId, req.body))));
  router.post('/records/:id/links', wrap(async (req, res) => res.status(201).json(await service.addLink(req.actor, req.params.id, req.body, legacy))));
  router.post('/records/:id/recommendations', wrap(async (req, res) => res.status(201).json(await service.recommend(req.actor, req.params.id, req.body))));
  router.get('/evidence/:id', wrap(async (req, res) => {
    const file = await service.evidence(req.actor, req.params.id);
    res.set('X-Content-Type-Options', 'nosniff').type('image/png').attachment(file.filename).send(file.bytes);
  }));
  router.get('/matrices', wrap(async (req, res) => res.json(await service.matrices(req.actor))));
  router.post('/matrices', wrap(async (req, res) => res.status(201).json(await service.createMatrix(req.actor, req.body))));
  router.post('/matrices/:id/versions', wrap(async (req, res) => res.status(201).json(await service.createMatrixVersion(req.actor, req.params.id, req.body))));
  router.get('/advisors/:id/history', wrap(async (req, res) => res.json(await service.advisorHistory(req.actor, req.params.id, legacy))));
  router.get('/courses', wrap(async (req, res) => {
    if (!['Administrador', 'Jefe de Calidad'].includes(req.actor.role)) D.fail('Consulta académica no autorizada', 403);
    const { data, error } = await db.from('cursos').select('id,nombre').eq('estado', 'Publicado').order('nombre').limit(200);
    if (error) D.fail('No se pudo consultar el catálogo de cursos', 503);
    res.json(data);
  }));
  return router;
}

module.exports = { createV2Router };
