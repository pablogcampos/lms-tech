const { Router } = require('express');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const mime = require('mime-types');
const db = require('../services/supabase.service');
const academic = require('../services/academico.service');
const students = require('../services/estudiante.service');
const evaluations = require('../services/evaluaciones.service');
const rbac = require('../services/rbac.service');
const { requireAuth } = require('../middlewares/auth.middleware');
const { authorizePermission } = require('../middlewares/role.middleware');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const pkg = require('./package');

const router = Router();
const isOffline = String(process.env.DATA_MODE || 'offline').toLowerCase() === 'offline';
const localRoot = path.join(__dirname, '..', '..', 'data', 'scorm');
const bucket = 'lms-scorm';
const tempRoot = path.join(os.tmpdir(), 'lms-scorm-import');
const MAX_CHUNK = 6 * 1024 * 1024;
const MAX_ENTRY_BYTES = Math.min(256, Math.max(8, Number(process.env.SCORM_MAX_ENTRY_MB) || 64)) * 1024 * 1024;
const fail = (error, label) => { if (error) throw new AppError(label, 503, error.message); };
const one = async (table, column, value) => {
  const result = await db.from(table).select('*').eq(column, value).maybeSingle();
  fail(result.error, `No se pudo consultar ${table}`);
  return result.data;
};
const latest = async (lessonId, readyOnly = false) => {
  let query = db.from('scorm_packages').select('*').eq('leccion_id', lessonId).order('version', { ascending: false }).limit(1);
  if (readyOnly) query = query.eq('status', 'Listo');
  const result = await query;
  fail(result.error, 'No se pudo consultar el paquete SCORM');
  return result.data?.[0] || null;
};
async function assertManager(user, lessonId) {
  rbac.assertPermission(user, 'courses.update');
  const lesson = await one('lecciones', 'id', lessonId);
  if (!lesson || lesson.tipo_contenido !== 'SCORM') throw new AppError('Paso SCORM no encontrado', 404);
  const module = await one('modulos', 'id', lesson.modulo_id);
  await academic.getCurso(module.curso_id);
  const { assertCourseManager } = require('../controllers/academico.controller');
  await assertCourseManager(user, module.curso_id);
  return lesson;
}
function validConfig(body) {
  const attempts = Number(body.attempts_allowed || 1);
  const passing = body.passing_score === '' || body.passing_score == null ? null : Number(body.passing_score);
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 100) throw new AppError('Los intentos deben estar entre 1 y 100', 400);
  if (passing != null && (!Number.isFinite(passing) || passing < 0 || passing > 100)) throw new AppError('La nota mínima debe estar entre 0 y 100', 400);
  if (!['completed_or_passed', 'passed'].includes(body.completion_rule || 'completed_or_passed')) throw new AppError('Criterio de finalización inválido', 400);
  return { attempts_allowed: attempts, passing_score: passing, completion_rule: body.completion_rule || 'completed_or_passed' };
}
function sessionToken(data) {
  return jwt.sign({ scorm: true, ...data }, process.env.JWT_SECRET, { expiresIn: '2h' });
}
const jsLiteral = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
function verifySession(token) {
  try {
    const value = jwt.verify(token, process.env.JWT_SECRET);
    if (!value.scorm) throw new Error('token');
    return value;
  } catch { throw new AppError('La sesión SCORM expiró; vuelve a abrir el paso', 401); }
}
function parseSessionSeconds(value) {
  const match = /^(\d{2,}):(\d{2}):(\d{2})(?:\.(\d{1,2}))?$/.exec(String(value || '00:00:00'));
  if (!match || Number(match[2]) > 59 || Number(match[3]) > 59) throw new AppError('Tiempo SCORM inválido', 400);
  return Number(match[1])*3600 + Number(match[2])*60 + Number(match[3]) + Number((match[4] || '0').padEnd(2,'0'))/100;
}
function formatTotalSeconds(value) {
  const total = Math.max(0, Math.floor(Number(value) || 0));
  return `${String(Math.floor(total/3600)).padStart(2,'0')}:${String(Math.floor(total%3600/60)).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;
}
async function storageUpload(packageId, filePath, buffer) {
  if (isOffline) {
    const destination = path.join(localRoot, String(packageId), filePath);
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.writeFile(destination, buffer);
    return;
  }
  const key = `${packageId}/${filePath}`;
  const result = await db.storage.from(bucket).upload(key, buffer, { contentType: mime.lookup(filePath) || 'application/octet-stream', upsert: false });
  fail(result.error, `No se pudo almacenar ${filePath}`);
}
async function storageDownload(packageId, filePath) {
  if (isOffline) return fsp.readFile(path.join(localRoot, String(packageId), filePath));
  const result = await db.storage.from(bucket).download(`${packageId}/${filePath}`);
  fail(result.error, 'No se pudo leer el archivo SCORM');
  return Buffer.from(await result.data.arrayBuffer());
}
async function processPackage(record, zipFile, entries) {
  let zip;
  const uploaded = [];
  try {
    zip = await pkg.openZip(zipFile);
    const map = new Map();
    await new Promise((resolve, reject) => {
      zip.on('error', reject); zip.on('end', resolve);
      zip.on('entry', (entry) => { map.set(entry.fileName, entry); zip.readEntry(); });
      zip.readEntry();
    });
    let next = 0;
    const workers = Array.from({ length: 2 }, async () => {
      while (next < entries.length) {
        const item = entries[next++];
        const entry = map.get(item.path);
        if (!entry) throw new Error(`Falta un archivo interno: ${item.path}`);
        const data = await pkg.entryStream(zip, entry);
        const chunks = []; let size = 0;
        for await (const chunk of data) { size += chunk.length; if (size > MAX_ENTRY_BYTES) throw new Error(`Archivo interno demasiado grande: ${item.path}`); chunks.push(chunk); }
        await storageUpload(record.id, item.path, Buffer.concat(chunks));
        uploaded.push(item.path);
      }
    });
    const results = await Promise.allSettled(workers);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    const result = await db.from('scorm_packages').update({ status: 'Listo' }).eq('id', record.id);
    fail(result.error, 'No se pudo activar el paquete');
  } catch (error) {
    console.error('SCORM import failed', record.id, error);
    if (isOffline) await fsp.rm(path.join(localRoot, String(record.id)), { recursive: true, force: true }).catch(console.error);
    else for (let i = 0; i < uploaded.length; i += 100) {
      const result = await db.storage.from(bucket).remove(uploaded.slice(i, i + 100).map((file) => `${record.id}/${file}`));
      if (result.error) console.error('SCORM cleanup failed', record.id, result.error);
    }
    await db.from('scorm_packages').update({ status: 'Error', error_message: String(error.message).slice(0, 500) }).eq('id', record.id);
  } finally {
    zip?.close();
    await fsp.rm(zipFile, { force: true }).catch(() => {});
  }
}
const upload = multer({ dest: tempRoot, limits: { fileSize: pkg.MAX_ZIP_BYTES }, fileFilter(req, file, done) {
  done(null, /\.zip$/i.test(file.originalname));
} }).single('archivo');
function uploadDirectory(uploadId) {
  if (!/^[a-f0-9-]{36}$/.test(uploadId)) throw new AppError('Carga no válida', 400);
  return path.join(tempRoot, uploadId);
}
async function pruneStaleUploads() {
  const items = await fsp.readdir(tempRoot, { withFileTypes: true }).catch(() => []);
  for (const item of items) {
    if (!/^[a-f0-9-]{36}(?:\.zip)?$/.test(item.name)) continue;
    const target = path.resolve(tempRoot, item.name);
    if (!target.startsWith(path.resolve(tempRoot) + path.sep)) continue;
    const stat = await fsp.stat(target).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > 24 * 60 * 60 * 1000) await fsp.rm(target, { recursive: item.isDirectory(), force: true }).catch(console.error);
  }
}
async function uploadMetadata(uploadId, lessonId, userId) {
  let metadata;
  try { metadata = JSON.parse(await fsp.readFile(path.join(uploadDirectory(uploadId), 'metadata.json'), 'utf8')); }
  catch { throw new AppError('La carga expiró. Vuelve a seleccionar el archivo.', 404); }
  if (Number(metadata.lessonId) !== Number(lessonId) || Number(metadata.userId) !== Number(userId)) throw new AppError('Carga no autorizada', 403);
  return metadata;
}
async function finishImport(lessonId, config, zipFile) {
  const info = await pkg.inspect(zipFile);
  const previous = await latest(lessonId);
  const insert = await db.from('scorm_packages').insert({
    leccion_id: Number(lessonId), version: (previous?.version || 0) + 1,
    title: info.title, sco_id: info.scoId, launch_path: info.launch,
    size_bytes: info.compressedBytes, unpacked_bytes: info.uncompressedBytes, file_count: info.entries.length,
    status: 'Procesando', ...config,
  }).select('*').single();
  fail(insert.error, 'No se pudo registrar el paquete');
  setImmediate(() => processPackage(insert.data, zipFile, info.entries).catch(console.error));
  return insert.data;
}

router.get('/vendor/scorm12.js', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.set('Access-Control-Allow-Origin', 'null');
  res.type('application/javascript');
  res.sendFile(path.join(path.dirname(require.resolve('scorm-again/scorm12')), '..', 'scorm12.min.js'));
});

router.options('/commit/:token', (req, res) => {
  res.set({ 'Access-Control-Allow-Origin': 'null', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Vary': 'Origin' }).sendStatus(204);
});
router.post('/commit/:token', asyncHandler(async (req, res) => {
  res.set({ 'Access-Control-Allow-Origin': 'null', 'Vary': 'Origin', 'Cache-Control': 'no-store' });
  const session = verifySession(req.params.token);
  const cmi = req.body?.cmi;
  if (!cmi || typeof cmi !== 'object' || Array.isArray(cmi) || JSON.stringify(cmi).length > 1500000) return res.status(400).json({ result: false, errorCode: 101 });
  const status = String(cmi.core?.lesson_status || 'not attempted');
  if (!['not attempted','incomplete','completed','passed','failed','browsed'].includes(status)) return res.status(400).json({ result: false, errorCode: 405 });
  const rawScore = cmi.core?.score?.raw;
  const score = rawScore === '' || rawScore == null ? null : Number(rawScore);
  if (score !== null && (!Number.isFinite(score) || score < 0 || score > 100)) return res.status(400).json({ result: false, errorCode: 405 });
  if (!session.preview) {
    const student = await one('usuarios', 'id', session.userId);
    if (student?.Estado !== 'Activo' || !(await students.isLessonAssigned(session.userId, session.lessonId))) throw new AppError('El acceso a la actividad fue revocado', 403);
    const attempt = await one('scorm_attempts', 'id', session.attemptId);
    if (!attempt || Number(attempt.usuario_id) !== Number(session.userId) || Number(attempt.package_id) !== Number(session.packageId)) throw new AppError('Intento SCORM no válido', 403);
    if (attempt.completed) return res.json({ result: true, errorCode: 0 });
    const record = await one('scorm_packages', 'id', session.packageId);
    const runtimeSession = await one('scorm_sessions', 'id', session.sessionId);
    if (!runtimeSession || Number(runtimeSession.attempt_id) !== Number(attempt.id)) throw new AppError('Sesión SCORM no válida', 403);
    const currentSeconds = parseSessionSeconds(cmi.core?.session_time);
    const totalSeconds = Number(attempt.total_seconds || 0) + Math.max(0, currentSeconds - Number(runtimeSession.last_seconds || 0));
    cmi.core.total_time = formatTotalSeconds(totalSeconds);
    const completed = (record.completion_rule === 'passed' ? status === 'passed' : ['completed','passed'].includes(status))
      && (record.passing_score == null || (score !== null && score >= Number(record.passing_score)));
    const saved = await db.from('scorm_attempts').update({ cmi, lesson_status: status, score, completed, total_seconds: totalSeconds, updated_at: new Date().toISOString() }).eq('id', attempt.id);
    fail(saved.error, 'No se pudo guardar el avance SCORM');
    const sessionSaved = await db.from('scorm_sessions').update({ last_seconds: currentSeconds }).eq('id', runtimeSession.id);
    fail(sessionSaved.error, 'No se pudo confirmar el tiempo de la sesión');
    if (completed) await academic.completeLeccion(session.userId, record.leccion_id, true);
  }
  res.json({ result: true, errorCode: 0 });
}));

router.get('/asset/:token/*', asyncHandler(async (req, res) => {
  const session = verifySession(req.params.token);
  const filePath = decodeURIComponent(req.params[0] || '');
  if (!pkg.safePath(filePath) || !filePath || filePath.endsWith('/')) throw new AppError('Ruta SCORM inválida', 400);
  const record = await one('scorm_packages', 'id', session.packageId);
  if (!record || record.status !== 'Listo' || Number(record.leccion_id) !== Number(session.lessonId)) throw new AppError('Paquete no disponible', 404);
  let data;
  try { data = await storageDownload(record.id, filePath); } catch { throw new AppError('Archivo del paquete no encontrado', 404); }
  const host = `${req.get('x-forwarded-proto') === 'https' ? 'https' : req.protocol}://${req.get('host')}`;
  res.set({
    'Cache-Control': filePath === record.launch_path ? 'private, no-store' : 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': 'null',
    'Content-Security-Policy': `sandbox allow-scripts; default-src 'none'; script-src ${host} 'unsafe-inline' blob:; style-src ${host} 'unsafe-inline'; img-src ${host} data: blob:; font-src ${host} data:; media-src ${host} data: blob:; connect-src ${host}; frame-src ${host} blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'`,
  });
  res.type(mime.lookup(filePath) || 'application/octet-stream');
  if (filePath === record.launch_path) {
    const initial = session.preview ? {} : (await one('scorm_attempts', 'id', session.attemptId))?.cmi || {};
    if (!session.preview) initial.core = { ...(initial.core || {}), entry: initial.core?.exit === 'suspend' ? 'resume' : '', exit: '', session_time: '00:00:00' };
    const student = session.preview ? { id: 'PREVIEW', name: 'Estudiante de prueba' } : await one('usuarios', 'id', session.userId);
    const studentId = session.preview ? 'PREVIEW' : String(student?.DNI || student?.dni || session.userId);
    const studentName = session.preview ? 'Estudiante de prueba' : String(student?.Nombres || student?.nombre || 'Estudiante');
    const script = `<script src="/api/scorm/vendor/scorm12.js"></script><script>window.API=new Scorm12API({lmsCommitUrl:${jsLiteral('/api/scorm/commit/' + req.params.token)},autocommit:true,autocommitSeconds:15,useAsynchronousCommits:false,enableOfflineSupport:false,logLevel:4});window.API.loadFromJSON(${jsLiteral(initial)});window.API.cmi.core.student_id=${jsLiteral(studentId)};window.API.cmi.core.student_name=${jsLiteral(studentName)};window.API.on('CommitSuccess',function(){parent.postMessage({type:'lms-scorm-status',status:window.API.cmi.core.lesson_status,lessonId:${Number(session.lessonId)}},${jsLiteral(host)})});</script>`;
    const html = data.toString('utf8');
    res.type('text/html').send(/<head([^>]*)>/i.test(html) ? html.replace(/<head([^>]*)>/i, `<head$1>${script}`) : script + html);
  } else {
    res.set('Accept-Ranges', 'bytes');
    const match = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ''));
    if (req.headers.range && !match) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Number(match[2]) : data.length - 1;
      if (start >= data.length || end < start || end >= data.length) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
      res.status(206).set('Content-Range', `bytes ${start}-${end}/${data.length}`).send(data.subarray(start, end + 1));
    } else res.send(data);
  }
}));

router.use(requireAuth);
router.get('/:lessonId/package', asyncHandler(async (req, res) => {
  if (rbac.hasRole(req.user, 'Estudiante')) {
    if (!(await students.isLessonAssigned(req.user.id, req.params.lessonId))) throw new AppError('Paso no asignado', 403);
  } else await assertManager(req.user, req.params.lessonId);
  res.json({ ok: true, data: await latest(req.params.lessonId) });
}));
router.get('/:lessonId/result', asyncHandler(async (req, res) => {
  if (!rbac.hasRole(req.user, 'Estudiante') || !(await students.isLessonAssigned(req.user.id, req.params.lessonId))) throw new AppError('Paso no asignado', 403);
  const record = await latest(req.params.lessonId, true);
  if (!record) throw new AppError('Paquete no disponible', 404);
  const result = await db.from('scorm_attempts').select('*').eq('package_id', record.id).eq('usuario_id', req.user.id).order('attempt_no', { ascending: false }).limit(1);
  fail(result.error, 'No se pudo consultar el resultado SCORM');
  res.json({ ok: true, data: { attempt: result.data?.[0] || null, package: record } });
}));
router.put('/:lessonId/config', authorizePermission('courses.update'), asyncHandler(async (req, res) => {
  await assertManager(req.user, req.params.lessonId);
  const record = await latest(req.params.lessonId);
  if (!record) throw new AppError('Carga primero el paquete SCORM', 400);
  const result = await db.from('scorm_packages').update(validConfig(req.body)).eq('id', record.id).select('*').single();
  fail(result.error, 'No se pudo configurar el paquete');
  res.json({ ok: true, data: result.data });
}));
router.post('/:lessonId/upload/start', authorizePermission('courses.update'), asyncHandler(async (req, res) => {
  await assertManager(req.user, req.params.lessonId);
  await pruneStaleUploads();
  const size = Number(req.body?.size);
  if (!Number.isInteger(size) || size < 1 || size > pkg.MAX_ZIP_BYTES || String(req.body?.name || '').length > 255 || !/\.zip$/i.test(String(req.body?.name || ''))) throw new AppError('Selecciona un ZIP SCORM válido de hasta 500 MB', 400);
  const uploadId = crypto.randomUUID();
  const dir = uploadDirectory(uploadId);
  await fsp.mkdir(dir, { recursive: true });
  const metadata = { lessonId: Number(req.params.lessonId), userId: req.user.id, name: req.body.name, size, parts: Math.ceil(size / MAX_CHUNK), config: validConfig(req.body), createdAt: Date.now() };
  await fsp.writeFile(path.join(dir, 'metadata.json'), JSON.stringify(metadata));
  res.status(201).json({ ok: true, data: { uploadId, chunkSize: MAX_CHUNK, parts: metadata.parts } });
}));
router.get('/:lessonId/upload/:uploadId/status', authorizePermission('courses.update'), asyncHandler(async (req, res) => {
  await assertManager(req.user, req.params.lessonId);
  const metadata = await uploadMetadata(req.params.uploadId, req.params.lessonId, req.user.id);
  const directory = uploadDirectory(req.params.uploadId);
  const received = [];
  for (let i = 0; i < metadata.parts; i++) {
    const expected = Math.min(MAX_CHUNK, metadata.size - i * MAX_CHUNK);
    if ((await fsp.stat(path.join(directory, `${i}.part`)).catch(() => null))?.size === expected) received.push(i);
  }
  res.json({ ok: true, data: { uploadId: req.params.uploadId, chunkSize: MAX_CHUNK, size: metadata.size, name: metadata.name, received } });
}));
router.put('/:lessonId/upload/:uploadId/:index', authorizePermission('courses.update'), asyncHandler(async (req, res) => {
  await assertManager(req.user, req.params.lessonId);
  const metadata = await uploadMetadata(req.params.uploadId, req.params.lessonId, req.user.id);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0 || index >= metadata.parts) throw new AppError('Fragmento no válido', 400);
  const expected = Math.min(MAX_CHUNK, metadata.size - index * MAX_CHUNK);
  if (Number(req.headers['content-length']) !== expected) throw new AppError('Tamaño de fragmento incorrecto', 400);
  const destination = path.join(uploadDirectory(req.params.uploadId), `${index}.part`);
  if ((await fsp.stat(destination).catch(() => null))?.size === expected) return res.json({ ok: true });
  const temp = destination + '.' + crypto.randomUUID() + '.tmp';
  let bytes = 0;
  try {
    await new Promise((resolve, reject) => {
      const output = fs.createWriteStream(temp, { flags: 'wx' });
      req.on('data', (chunk) => { bytes += chunk.length; if (bytes > expected) req.destroy(); });
      req.on('error', reject); output.on('error', reject); output.on('finish', resolve);
      req.pipe(output);
    });
    if (bytes !== expected) throw new AppError('Carga incompleta. Reintenta este fragmento.', 400);
    await fsp.rename(temp, destination);
    res.json({ ok: true });
  } finally { await fsp.rm(temp, { force: true }).catch(() => {}); }
}));
router.post('/:lessonId/upload/:uploadId/finish', authorizePermission('courses.update'), asyncHandler(async (req, res) => {
  await assertManager(req.user, req.params.lessonId);
  const metadata = await uploadMetadata(req.params.uploadId, req.params.lessonId, req.user.id);
  const dir = uploadDirectory(req.params.uploadId);
  const zipFile = path.join(tempRoot, req.params.uploadId + '.zip');
  try {
    const output = await fsp.open(zipFile, 'wx');
    try {
      for (let i = 0; i < metadata.parts; i++) {
        const part = await fsp.readFile(path.join(dir, `${i}.part`));
        if (part.length !== Math.min(MAX_CHUNK, metadata.size - i * MAX_CHUNK)) throw new AppError('Falta un fragmento del ZIP. Reanuda la carga.', 409);
        for (let offset = 0; offset < part.length;) offset += (await output.write(part, offset, part.length - offset)).bytesWritten;
      }
    } finally { await output.close(); }
    const result = await finishImport(req.params.lessonId, metadata.config, zipFile);
    await fsp.rm(dir, { recursive: true, force: true });
    res.status(202).json({ ok: true, data: result });
  } catch (error) { await fsp.rm(zipFile, { force: true }).catch(() => {}); throw error; }
}));
router.post('/:lessonId/upload', authorizePermission('courses.update'), asyncHandler(async (req, res) => {
  await assertManager(req.user, req.params.lessonId);
  await new Promise((resolve, reject) => upload(req, res, (error) => error ? reject(error) : resolve()));
  if (!req.file) throw new AppError('Selecciona un ZIP SCORM 1.2', 400);
  try {
    const result = await finishImport(req.params.lessonId, validConfig(req.body), req.file.path);
    res.status(202).json({ ok: true, data: result });
  } catch (error) {
    await fsp.rm(req.file.path, { force: true });
    throw error;
  }
}));
router.post('/:lessonId/session', asyncHandler(async (req, res) => {
  const preview = req.body?.preview === true;
  const lesson = preview ? await assertManager(req.user, req.params.lessonId) : await one('lecciones', 'id', req.params.lessonId);
  if (!lesson || lesson.tipo_contenido !== 'SCORM') throw new AppError('Paso SCORM no encontrado', 404);
  if (!preview) {
    if (!rbac.hasRole(req.user, 'Estudiante')) throw new AppError('Solo estudiantes pueden iniciar este paso', 403);
    if (lesson.estado !== 'Publicado' || !(await students.isLessonAssigned(req.user.id, lesson.id))) throw new AppError('Paso no asignado', 403);
    await evaluations.assertLessonUnlocked(req.user.id, lesson.id);
  }
  const record = await latest(lesson.id, true);
  if (!record) throw new AppError('El paquete SCORM todavía no está listo', 409);
  let attempt = null;
  if (!preview) {
    const result = await db.from('scorm_attempts').select('*').eq('package_id', record.id).eq('usuario_id', req.user.id).order('attempt_no', { ascending: false }).limit(1);
    fail(result.error, 'No se pudo consultar el intento');
    attempt = result.data?.[0] || null;
    if (!attempt || (req.body?.retry === true && ['completed','passed','failed'].includes(attempt.lesson_status))) {
      const next = (attempt?.attempt_no || 0) + 1;
      if (next > record.attempts_allowed) throw new AppError('No quedan intentos disponibles', 409);
      const created = await db.from('scorm_attempts').insert({ package_id: record.id, usuario_id: req.user.id, attempt_no: next, cmi: {}, total_seconds: 0 }).select('*').single();
      fail(created.error, 'No se pudo iniciar el intento');
      attempt = created.data;
    }
  }
  let sessionId = null;
  if (!preview) {
    sessionId = crypto.randomUUID();
    const created = await db.from('scorm_sessions').insert({ id: sessionId, attempt_id: attempt.id, last_seconds: 0 });
    fail(created.error, 'No se pudo abrir la sesión SCORM');
  }
  const token = sessionToken({ packageId: record.id, lessonId: Number(lesson.id), userId: req.user.id, attemptId: attempt?.id || null, sessionId, preview });
  res.json({ ok: true, data: { url: `/api/scorm/asset/${token}/${record.launch_path}`, package: record, attempt, preview } });
}));

module.exports = router;
