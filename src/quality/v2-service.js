const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const D = require('./domain');
const { images } = require('./service');
const AppError = require('../utils/AppError');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KINDS = ['Incidencia', 'Feedback', 'Monitoreo', 'Plan de acción'];
const STATES = {
  Incidencia: ['Pendiente', 'En gestión', 'Regularizada', 'Cerrada'],
  Feedback: ['Pendiente', 'Realizado', 'Confirmado', 'Cerrado'],
  Monitoreo: ['Pendiente', 'Realizado', 'Cerrado'],
  'Plan de acción': ['Pendiente', 'En ejecución', 'Completado', 'Validado'],
};
const CHANNELS = ['Llamada', 'Conversación escrita', 'Gestión de leads', 'Proceso comercial', 'Procedimiento operativo'];
const CRITICALITIES = ['Baja', 'Media', 'Alta', 'Crítica'];
const DEFAULT_SETTINGS = {
  incident_categories: ['Incumplimiento de procesos', 'Error comercial', 'Error de tipificación', 'Información incorrecta', 'Incumplimiento de protocolos', 'Mala práctica operativa', 'Gestión inadecuada de leads', 'Incumplimiento de tiempos de atención', 'Otra incidencia'],
  feedback_types: ['Correctivo', 'Preventivo', 'Reforzamiento', 'Reconocimiento'],
  modalities: ['Presencial', 'Virtual', 'Telefónico', 'Escrito'],
  criticalities: CRITICALITIES,
  recurrence: { occurrences: 3, days: 30 },
};
const validateId = value => { if (!UUID.test(String(value))) D.fail('Identificador inválido'); return value; };
const short = (value, label, max = 200) => D.text(value, label, max);
const optional = (value, label, max = 500) => value ? D.text(value, label, max) : '';
const validChoice = (value, choices, label) => { if (!choices.includes(value)) D.fail(`${label} inválido`); return value; };
const queryResult = async query => {
  const { data, error, count } = await query;
  if (error) throw new AppError(error.code === '23505' ? 'Registro duplicado' : error.code === '40001' ? 'Otro usuario cambió el registro. Recarga la página.' : 'No se pudo completar la operación de Calidad', error.code === '23505' || error.code === '40001' ? 409 : 503);
  return { data, count };
};

function createV2Service(db) {
  const table = name => db.from(`quality_v2_${name}`);
  const rows = async query => (await queryResult(query)).data;
  const canWrite = actor => { if (!['Administrador', 'Calidad', 'Jefe de Calidad', 'Monitor de Calidad'].includes(actor.role)) D.fail('No tienes permiso para registrar casos', 403); };
  const canConfigure = actor => { if (!['Administrador', 'Jefe de Calidad'].includes(actor.role)) D.fail('Solo la jefatura puede configurar Calidad', 403); };
  const scoped = (query, actor) => {
    if (actor.role === 'Supervisor') return query.eq('supervisor_id', actor.supervisor_id);
    if (actor.role === 'Asesor') return query.eq('advisor_id', actor.advisor_id);
    if (actor.role === 'Monitor de Calidad') return query.eq('campaign_id', actor.campaign_id);
    if (!['Administrador', 'Calidad', 'Jefe de Calidad'].includes(actor.role)) D.fail('Acceso no autorizado', 403);
    return query;
  };
  async function settings(actor) {
    if (!['Administrador', 'Calidad', 'Jefe de Calidad', 'Monitor de Calidad'].includes(actor.role)) D.fail('Acceso no autorizado', 403);
    const stored = await rows(table('settings').select('key,value'));
    return { ...DEFAULT_SETTINGS, ...Object.fromEntries(stored.map(item => [item.key, item.value])) };
  }
  async function updateSetting(actor, key, input) {
    canConfigure(actor);
    if (!(key in DEFAULT_SETTINGS)) D.fail('Configuración desconocida', 404);
    let value;
    if (key === 'recurrence') {
      const occurrences = Number(input.occurrences), days = Number(input.days);
      if (!Number.isInteger(occurrences) || occurrences < 2 || occurrences > 100 || !Number.isInteger(days) || days < 1 || days > 365) D.fail('Criterio de reincidencia inválido');
      value = { occurrences, days };
    } else {
      if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) D.fail('Define entre 1 y 100 opciones');
      value = [...new Set(input.items.map(item => short(item, 'opción', 120)))];
    }
    const existing = await rows(table('settings').select('key').eq('key', key).maybeSingle());
    if (existing) await rows(table('settings').update({ value, updated_by: actor.id, updated_at: new Date().toISOString() }).eq('key', key));
    else await rows(table('settings').insert({ key, value, updated_by: actor.id }));
    return { key, value };
  }
  const recordQuery = (actor, filters = {}, columns = '*') => {
    let query = scoped(table('records').select(columns, { count: 'exact' }), actor);
    if (filters.kind) query = query.eq('kind', validChoice(filters.kind, KINDS, 'Tipo'));
    if (filters.state) query = query.eq('state', short(filters.state, 'estado', 30));
    if (filters.campaign_id) query = query.eq('campaign_id', validateId(filters.campaign_id));
    if (filters.supervisor_id) query = query.eq('supervisor_id', validateId(filters.supervisor_id));
    if (filters.advisor_id) query = query.eq('advisor_id', validateId(filters.advisor_id));
    if (filters.from) query = query.gte('created_at', D.instant(filters.from, 'desde'));
    if (filters.to) query = query.lte('created_at', D.instant(filters.to, 'hasta'));
    if (filters.q) query = query.ilike('search_text', `%${short(filters.q, 'búsqueda', 100).replace(/[%_\\]/g, '')}%`);
    return query;
  };

  async function get(actor, recordId) {
    const record = await rows(scoped(table('records').select('*').eq('id', validateId(recordId)), actor).maybeSingle());
    if (!record) D.fail('Registro no encontrado', 404);
    const [events, evidence, tasks, links, recommendations] = await Promise.all([
      rows(table('events').select('*').eq('record_id', record.id).order('created_at')),
      rows(table('evidence').select('id,filename,mime,created_at').eq('record_id', record.id)),
      record.kind === 'Plan de acción' ? rows(table('plan_tasks').select('*').eq('plan_id', record.id).order('created_at')) : [],
      rows(table('links').select('*').eq('record_id', record.id)),
      rows(table('recommendations').select('*').eq('record_id', record.id)),
    ]);
    return { ...record, events, evidence, tasks, links, recommendations };
  }

  async function list(actor, filters = {}) {
    const page = Math.max(1, Math.min(2000, Number(filters.page) || 1));
    const size = 30;
    const result = await queryResult(recordQuery(actor, filters).order('created_at', { ascending: false }).range((page - 1) * size, page * size - 1));
    return { rows: result.data || [], total: result.count || 0, page, size };
  }

  async function exportRecords(actor, filters = {}) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Calidad');
    sheet.columns = [['Código', 'code'], ['Tipo', 'kind'], ['Título', 'title'], ['Descripción', 'description'], ['Estado', 'state'], ['Criticidad', 'criticality'], ['Fecha', 'created_at'], ['Campaña', 'campaign_id'], ['Supervisor', 'supervisor_id'], ['Asesor', 'advisor_id'], ['Monitor', 'creator_name']].map(([header, key]) => ({ header, key, width: 25 }));
    for (let offset = 0; offset < 10000; offset += 500) {
      const result = await queryResult(recordQuery(actor, filters).order('created_at', { ascending: false }).range(offset, offset + 499));
      if ((result.count || 0) > 10000) D.fail('Reduce los filtros: máximo 10 000 registros por exportación', 413);
      for (const row of result.data || []) sheet.addRow(row);
      if ((result.data || []).length < 500) break;
    }
    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = 'A1:K1';
    return workbook.xlsx.writeBuffer();
  }

  async function prepare(actor, input) {
    const config = await settings(actor);
    const kind = validChoice(input.kind, KINDS, 'Tipo');
    validateId(input.request_key);
    const title = short(input.title, 'título');
    const description = short(input.description, 'descripción', 5000);
    const happenedAt = input.happened_at ? D.instant(input.happened_at, 'fecha') : new Date().toISOString();
    const dueAt = input.due_at ? D.instant(input.due_at, 'fecha límite') : null;
    if (dueAt && dueAt < happenedAt) D.fail('La fecha límite debe ser posterior al registro');
    let advisor = null;
    if (input.advisor_id) {
      advisor = await rows(db.from('quality_advisors').select('*').eq('id', validateId(input.advisor_id)).eq('active', true).maybeSingle());
      if (!advisor) D.fail('Asesor no encontrado o inactivo', 404);
    }
    if (kind !== 'Plan de acción' && !advisor) D.fail('Selecciona un asesor');
    let campaignId = advisor?.campaign_id || null;
    let supervisorId = advisor?.supervisor_id || null;
    if (!advisor && input.campaign_id) {
      const campaign = await rows(db.from('quality_campaigns').select('id').eq('id', validateId(input.campaign_id)).eq('active', true).maybeSingle());
      if (!campaign) D.fail('Campaña no encontrada', 404);
      campaignId = campaign.id;
    }
    if (actor.role === 'Monitor de Calidad' && campaignId !== actor.campaign_id) D.fail('Campaña fuera de tu ámbito', 403);
    const details = {};
    let criticality = null;
    let tasks = [];
    if (kind === 'Incidencia') {
      details.category = validChoice(input.category, config.incident_categories, 'Categoría');
      details.reason = short(input.reason, 'motivo', 200);
      details.channel = short(input.channel, 'canal', 120);
      details.immediate_action = optional(input.immediate_action, 'acción inmediata', 2000);
      details.responsible = optional(input.responsible, 'responsable', 150);
      criticality = validChoice(input.criticality, config.criticalities, 'Criticidad');
    } else if (kind === 'Feedback') {
      details.feedback_type = validChoice(input.feedback_type, config.feedback_types, 'Tipo de feedback');
      details.modality = validChoice(input.modality, config.modalities, 'Modalidad');
      details.strengths = optional(input.strengths, 'fortalezas', 2000);
      details.improvements = short(input.improvements, 'oportunidades de mejora', 2000);
      details.commitment = short(input.commitment, 'compromiso', 2000);
      details.followup_at = input.followup_at ? D.instant(input.followup_at, 'seguimiento') : null;
    } else if (kind === 'Monitoreo') {
      const version = await rows(table('matrix_versions').select('*').eq('id', validateId(input.matrix_version_id)).maybeSingle());
      if (!version?.published_at) D.fail('Selecciona una matriz publicada', 400);
      const matrix = await rows(table('matrices').select('*').eq('id', version.matrix_id).eq('active', true).maybeSingle());
      if (!matrix || matrix.campaign_id !== campaignId) D.fail('La matriz no corresponde a la campaña', 400);
      const scores = Array.isArray(input.scores) ? input.scores : [];
      if (scores.length !== version.criteria.length || new Set(scores.map(item => String(item.id))).size !== scores.length) D.fail('Evalúa cada criterio una sola vez');
      let weighted = 0; let possible = 0; let criticalFailure = false;
      for (const criterion of version.criteria) {
        const score = scores.find(item => String(item.id) === String(criterion.id));
        if (!score) D.fail(`Falta evaluar: ${criterion.label}`);
        if (score.not_applicable) continue;
        const value = Number(score.value);
        if (!Number.isFinite(value) || value < 0 || value > criterion.max) D.fail(`Puntaje inválido: ${criterion.label}`);
        weighted += criterion.weight * value / criterion.max;
        possible += criterion.weight;
        if (criterion.critical && value === 0) criticalFailure = true;
      }
      if (!possible) D.fail('La matriz no puede tener todos los criterios no aplicables');
      details.matrix_version_id = version.id;
      details.matrix_snapshot = version.criteria;
      details.scores = scores.map(item => ({ id: String(item.id), value: item.not_applicable ? null : Number(item.value), not_applicable: Boolean(item.not_applicable) }));
      details.score = Math.round(weighted / possible * 10000) / 100;
      details.critical_failure = criticalFailure;
      details.channel = matrix.channel;
      details.strengths = optional(input.strengths, 'fortalezas', 2000);
      details.improvements = optional(input.improvements, 'mejoras', 2000);
    } else {
      if (!campaignId) D.fail('Selecciona la campaña del plan');
      details.plan_type = validChoice(input.plan_type, ['Correctivo', 'Preventivo', 'Reforzamiento'], 'Tipo de plan');
      details.objective = short(input.objective, 'objetivo', 2000);
      details.indicator = short(input.indicator, 'indicador', 500);
      details.responsible = short(input.responsible, 'responsable', 150);
      if (!Array.isArray(input.tasks) || !input.tasks.length || input.tasks.length > 30) D.fail('Agrega entre 1 y 30 actividades');
      tasks = input.tasks.map(task => ({ title: short(task.title, 'actividad'), responsible: optional(task.responsible, 'responsable', 150), due_at: task.due_at ? D.instant(task.due_at, 'fecha de actividad') : null }));
    }
    return { record: { kind, request_key: input.request_key, created_by: actor.id, creator_name: actor.name, campaign_id: campaignId, supervisor_id: supervisorId, advisor_id: advisor?.id || null, title, description, state: 'Pendiente', criticality, happened_at: happenedAt, due_at: dueAt, details }, tasks };
  }

  async function create(actor, input, files = []) {
    canWrite(actor);
    const { record, tasks } = await prepare(actor, input);
    const evidence = await images(files);
    record.request_hash = crypto.createHash('sha256').update(JSON.stringify({ input, evidence: evidence.map(file => crypto.createHash('sha256').update(file.data).digest('hex')), tasks })).digest('hex');
    const saved = await rows(db.rpc('quality_v2_create', { p_record: record, p_evidence: evidence, p_tasks: tasks }));
    return { record: await get(actor, saved.id), duplicate: saved.duplicate };
  }

  async function transition(actor, recordId, input) {
    const record = await get(actor, recordId);
    if (['Asesor', 'Formador'].includes(actor.role)) D.fail('No puedes modificar este registro', 403);
    if (actor.role === 'Supervisor' && record.supervisor_id !== actor.supervisor_id) D.fail('Caso fuera de tu equipo', 403);
    const sequence = STATES[record.kind];
    const next = validChoice(input.state, sequence, 'Estado');
    if (sequence.indexOf(next) !== sequence.indexOf(record.state) + 1) D.fail('Transición de estado no permitida', 409);
    if (['Supervisor', 'Monitor de Calidad'].includes(actor.role) && ['Cerrada', 'Cerrado', 'Validado'].includes(next)) D.fail('El cierre requiere validación de la jefatura de Calidad', 403);
    if (record.kind === 'Plan de acción' && next === 'Completado' && record.tasks.some(task => !task.done_at)) D.fail('Completa todas las actividades del plan');
    const note = short(input.note, 'comentario', 2000);
    await rows(db.rpc('quality_v2_transition', { p_id: record.id, p_version: Number(input.version), p_actor: actor.id, p_name: actor.name, p_state: next, p_note: note }));
    return get(actor, record.id);
  }

  async function completeTask(actor, recordId, taskId, input) {
    const record = await get(actor, recordId);
    if (record.kind !== 'Plan de acción' || ['Asesor', 'Formador'].includes(actor.role)) D.fail('No puedes completar esta actividad', 403);
    if (!record.tasks.some(task => task.id === validateId(taskId))) D.fail('Actividad no encontrada', 404);
    await rows(db.rpc('quality_v2_complete_task', { p_task: taskId, p_actor: actor.id, p_name: actor.name, p_note: optional(input.note, 'nota', 2000) }));
    return get(actor, record.id);
  }

  async function evidence(actor, evidenceId) {
    const file = await rows(table('evidence').select('*').eq('id', validateId(evidenceId)).maybeSingle());
    if (!file) D.fail('Evidencia no encontrada', 404);
    await get(actor, file.record_id);
    return { filename: file.filename, bytes: Buffer.from(file.content.replace(/^\\x/, ''), 'hex') };
  }

  async function matrices(actor) {
    if (!['Administrador', 'Calidad', 'Jefe de Calidad', 'Monitor de Calidad'].includes(actor.role)) D.fail('Acceso no autorizado', 403);
    let query = table('matrices').select('*').order('created_at', { ascending: false });
    if (actor.role === 'Monitor de Calidad') query = query.eq('campaign_id', actor.campaign_id);
    const matrices = await rows(query);
    const versions = await rows(table('matrix_versions').select('*').order('version', { ascending: false }));
    return matrices.map(matrix => ({ ...matrix, versions: versions.filter(version => version.matrix_id === matrix.id) }));
  }
  async function createMatrix(actor, input) {
    canConfigure(actor);
    const campaign = await rows(db.from('quality_campaigns').select('id').eq('id', validateId(input.campaign_id)).eq('active', true).maybeSingle());
    if (!campaign) D.fail('Campaña no encontrada', 404);
    const channel = validChoice(input.channel, CHANNELS, 'Canal');
    return rows(table('matrices').insert({ campaign_id: campaign.id, name: short(input.name, 'matriz', 150), channel, created_by: actor.id }).select('*').single());
  }
  async function createMatrixVersion(actor, matrixId, input) {
    canConfigure(actor);
    const matrix = await rows(table('matrices').select('*').eq('id', validateId(matrixId)).maybeSingle());
    if (!matrix) D.fail('Matriz no encontrada', 404);
    const criteria = input.criteria;
    if (!Array.isArray(criteria) || !criteria.length || criteria.length > 50) D.fail('Define entre 1 y 50 criterios');
    const seen = new Set();
    const clean = criteria.map((criterion, index) => {
      const id = optional(criterion.id, 'ID de criterio', 60) || String(index + 1);
      if (seen.has(id)) D.fail('Identificador de criterio duplicado');
      seen.add(id);
      const weight = Number(criterion.weight), max = Number(criterion.max);
      if (!Number.isFinite(weight) || weight <= 0 || weight > 100 || !Number.isFinite(max) || max <= 0 || max > 100) D.fail('Peso o escala inválidos');
      return { id, label: short(criterion.label, 'criterio', 150), weight, max, critical: Boolean(criterion.critical) };
    });
    const versions = await rows(table('matrix_versions').select('version').eq('matrix_id', matrix.id).order('version', { ascending: false }).limit(1));
    return rows(table('matrix_versions').insert({ matrix_id: matrix.id, version: Number(versions[0]?.version || 0) + 1, criteria: clean, published_at: new Date().toISOString(), created_by: actor.id }).select('*').single());
  }

  async function addLink(actor, recordId, input, legacy) {
    canWrite(actor);
    const record = await get(actor, recordId);
    const targetKind = validChoice(input.target_kind, ['Alerta', ...KINDS], 'Tipo relacionado');
    const targetId = validateId(input.target_id);
    if (targetKind === 'Alerta') {
      if (['Jefe de Calidad', 'Monitor de Calidad'].includes(actor.role)) {
        let query = db.from('quality_alerts').select('id,campaign_id').eq('id', targetId);
        if (actor.role === 'Monitor de Calidad') query = query.eq('campaign_id', actor.campaign_id);
        if (!await rows(query.maybeSingle())) D.fail('Alerta no encontrada', 404);
      } else await legacy.get(actor, targetId);
    }
    else {
      const target = await get(actor, targetId);
      if (target.kind !== targetKind) D.fail('El tipo del registro relacionado no coincide');
      if (record.id === target.id) D.fail('Un registro no puede relacionarse consigo mismo');
    }
    await rows(table('links').insert({ record_id: record.id, target_kind: targetKind, target_id: targetId }));
    return get(actor, record.id);
  }

  async function recommend(actor, recordId, input) {
    canConfigure(actor);
    const record = await get(actor, recordId);
    const courseId = Number(input.course_id);
    if (!Number.isInteger(courseId) || courseId <= 0) D.fail('Curso inválido');
    const course = await rows(db.from('cursos').select('id,nombre,estado').eq('id', courseId).eq('estado', 'Publicado').maybeSingle());
    if (!course) D.fail('Curso publicado no encontrado', 404);
    await rows(table('recommendations').insert({ record_id: record.id, course_id: courseId, reason: short(input.reason, 'motivo', 1000), created_by: actor.id }));
    return get(actor, record.id);
  }

  async function summary(actor, filters = {}) {
    const kinds = await Promise.all(KINDS.map(async kind => {
      const counted = await queryResult(recordQuery(actor, { ...filters, kind }, 'id').limit(0));
      return [kind, counted.count || 0];
    }));
    const recent = await rows(recordQuery(actor, filters).order('created_at', { ascending: false }).limit(8));
    const pending = await queryResult(recordQuery(actor, { ...filters, state: 'Pendiente' }, 'id').limit(0));
    const total = kinds.reduce((sum, [, count]) => sum + count, 0);
    const settingsRow = await rows(table('settings').select('value').eq('key', 'recurrence').maybeSingle());
    const rule = settingsRow?.value || DEFAULT_SETTINGS.recurrence;
    const since = new Date(Date.now() - rule.days * 86400000).toISOString();
    const recurrenceFilters = { ...filters, kind: 'Incidencia', from: !filters.from || filters.from < since ? since : filters.from };
    const incidentCount = await queryResult(recordQuery(actor, recurrenceFilters, 'id').limit(0));
    let repeatAdvisors = null, trend = null, averageRegularization = null;
    if ((incidentCount.count || 0) <= 1000 && total <= 1000) {
      const incidents = await rows(recordQuery(actor, recurrenceFilters).order('created_at', { ascending: false }).limit(1000));
      const groups = new Map();
      for (const row of incidents) {
        if (!row.advisor_id) continue;
        const key = `${row.advisor_id}:${row.details?.category || ''}`;
        groups.set(key, (groups.get(key) || 0) + 1);
      }
      repeatAdvisors = new Set([...groups].filter(([, count]) => count >= rule.occurrences).map(([key]) => key.split(':')[0])).size;
      const durations = incidents.filter(row => row.regularized_at).map(row => (new Date(row.regularized_at) - new Date(row.created_at)) / 3600000).filter(Number.isFinite);
      averageRegularization = durations.length ? Math.round(durations.reduce((sum, hours) => sum + hours, 0) / durations.length * 10) / 10 : null;
      const all = await rows(recordQuery(actor, filters).order('created_at', { ascending: false }).limit(1000));
      const days = new Map();
      for (const row of all) {
        const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(row.created_at));
        days.set(day, (days.get(day) || 0) + 1);
      }
      trend = [...days].sort(([a], [b]) => a.localeCompare(b)).slice(-14).map(([day, count]) => ({ day, count }));
    }
    return { counts: Object.fromEntries(kinds), total, pending: pending.count || 0, recent, repeat_advisors: repeatAdvisors, average_regularization_hours: averageRegularization, trend, recurrence_rule: rule };
  }

  async function advisorHistory(actor, advisorId, legacy) {
    const advisor = await rows(db.from('quality_advisors').select('*').eq('id', validateId(advisorId)).maybeSingle());
    if (!advisor) D.fail('Asesor no encontrado', 404);
    if (actor.role === 'Supervisor' && advisor.supervisor_id !== actor.supervisor_id || actor.role === 'Asesor' && advisor.id !== actor.advisor_id || actor.role === 'Monitor de Calidad' && advisor.campaign_id !== actor.campaign_id) D.fail('Asesor fuera de tu ámbito', 403);
    const records = await rows(scoped(table('records').select('*').eq('advisor_id', advisor.id), actor).order('created_at', { ascending: false }).limit(100));
    const alerts = ['Jefe de Calidad', 'Monitor de Calidad'].includes(actor.role)
      ? await rows(db.from('quality_alerts').select('id,code,state,created_at').eq('advisor_id', advisor.id).order('created_at', { ascending: false }).limit(100))
      : await legacy.list(actor, { advisor_id: advisor.id }, true);
    const counts = (await summary(actor, { advisor_id: advisor.id })).counts;
    const timeline = [
      ...records.map(row => ({ id: row.id, code: row.code, kind: row.kind, state: row.state, created_at: row.created_at })),
      ...alerts.map(row => ({ id: row.id, code: row.code, kind: 'Alerta', state: row.state, created_at: row.created_at })),
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return { advisor, counts, alert_count: alerts.length, timeline: timeline.slice(0, 100) };
  }

  async function access(actor) {
    if (actor.role !== 'Administrador') D.fail('Solo el administrador puede gestionar accesos', 403);
    const [members, users, campaigns] = await Promise.all([
      rows(table('access').select('*').order('user_id')),
      rows(db.from('usuarios').select('id,Nombres,usuario,rol:roles!usuarios_rol_id_fkey(nombre)').order('id')),
      rows(db.from('quality_campaigns').select('id,name').eq('active', true).order('name')),
    ]);
    return { members, users: users.filter(user => user.rol?.nombre && !['Administrador', 'Estudiante', 'Postulante'].includes(user.rol.nombre)), campaigns };
  }

  async function setAccess(actor, input) {
    if (actor.role !== 'Administrador') D.fail('Solo el administrador puede gestionar accesos', 403);
    const userId = Number(input.user_id);
    if (!Number.isSafeInteger(userId) || userId <= 0) D.fail('Usuario inválido');
    const profile = validChoice(input.profile, ['Jefe de Calidad', 'Monitor de Calidad', 'Formador'], 'Perfil');
    const user = await rows(db.from('usuarios').select('id,rol:roles!usuarios_rol_id_fkey(nombre)').eq('id', userId).maybeSingle());
    if (!user?.rol?.nombre || ['Estudiante', 'Postulante'].includes(user.rol.nombre)) D.fail('Selecciona un usuario interno', 403);
    if (user.rol.nombre === 'Administrador') D.fail('El administrador ya tiene acceso integral', 409);
    const existingLegacy = await rows(db.from('quality_members').select('user_id').eq('user_id', userId).eq('active', true).maybeSingle());
    if (existingLegacy) D.fail('Desactiva primero el acceso anterior de Calidad para asignar este perfil', 409);
    const campaignId = profile === 'Jefe de Calidad' ? null : validateId(input.campaign_id);
    if (campaignId) {
      const campaign = await rows(db.from('quality_campaigns').select('id').eq('id', campaignId).eq('active', true).maybeSingle());
      if (!campaign) D.fail('Campaña no encontrada', 404);
    }
    const value = { user_id: userId, profile, campaign_id: campaignId, active: input.active !== false, granted_by: actor.id, updated_at: new Date().toISOString() };
    return rows(table('access').upsert(value).select('*').single());
  }

  async function trainingNeeds(actor) {
    if (!['Administrador', 'Jefe de Calidad', 'Formador'].includes(actor.role)) D.fail('Acceso no autorizado', 403);
    const recommendations = await rows(table('recommendations').select('record_id,course_id,reason,status,created_at').order('created_at', { ascending: false }).limit(500));
    if (!recommendations.length) return [];
    let query = table('records').select('id,code,title,campaign_id').in('id', [...new Set(recommendations.map(item => item.record_id))]);
    if (actor.role === 'Formador') query = query.eq('campaign_id', actor.campaign_id);
    const records = await rows(query);
    const visible = new Map(records.map(record => [record.id, record]));
    return recommendations.filter(item => visible.has(item.record_id)).map(item => {
      const record = visible.get(item.record_id);
      return { code: record.code, title: record.title, campaign_id: record.campaign_id, course_id: item.course_id, reason: item.reason, status: item.status, created_at: item.created_at };
    });
  }

  return { get, list, create, transition, completeTask, evidence, matrices, createMatrix, createMatrixVersion, addLink, recommend, summary, advisorHistory, settings, updateSetting, exportRecords, access, setAccess, trainingNeeds };
}

module.exports = { createV2Service, KINDS, STATES };
