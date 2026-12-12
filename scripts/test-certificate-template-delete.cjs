const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'techcenter-certificate-delete-'));
process.env.DATA_MODE = 'offline';
process.env.LOCAL_DATABASE_FILE = path.join(directory, 'database.json');

const database = require('../src/config/local-database');
const templates = require('../src/services/certificados.service');

(async () => {
  const { data: [original] } = await database.from('certificado_plantillas').insert({
    nombre: 'Diploma Techcenter+', titulo: 'Diploma base', activo: true, curso_id: 1,
  }).select('*');
  await database.from('certificados').insert({ usuario_id: 1, curso_id: 1, codigo: 'CERT-1' });

  assert.equal((await templates.listTemplates())[0].curso.nombre, 'Induccion a Techcenter+');
  assert.equal((await templates.deleteTemplate(original.id)).id, original.id);
  assert.deepEqual(await templates.listTemplates(), [], 'A deleted base template must stay deleted');
  assert.deepEqual(await templates.listTemplates(), [], 'Repeated reads must not recreate templates');
  const { data: certificates } = await database.from('certificados').select('*');
  assert.equal(certificates.length, 1, 'Deleting a template must preserve issued certificates');

  const custom = await templates.createTemplate({ nombre: 'Nuevo diseño', titulo: 'Certificado personalizado', curso_id: 1 }, 1);
  assert.equal(custom.curso.id, 1);
  const updated = await templates.updateTemplate(custom.id, { nombre: 'Nuevo diseño', titulo: 'Certificado personalizado', curso_id: 1 }, 1);
  assert.equal(updated.curso.id, 1);
  assert.equal((await templates.listTemplates()).length, 1);
  await templates.deleteTemplate(custom.id);
  assert.deepEqual(await templates.listTemplates(), []);
  console.log('PASS certificate templates: deletion persists, empty lists stay empty and issued certificates remain.');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  fs.rmSync(directory, { recursive: true, force: true });
});
