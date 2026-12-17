'use strict';
const QV2 = {
 views: { incidents: 'Incidencia', feedbacks: 'Feedback', monitorings: 'Monitoreo', plans: 'Plan de acción' },
 labels: { Incidencia: 'Incidencias', Feedback: 'Feedbacks', Monitoreo: 'Monitoreos', 'Plan de acción': 'Planes de acción' },
 states: { Incidencia: ['Pendiente', 'En gestión', 'Regularizada', 'Cerrada'], Feedback: ['Pendiente', 'Realizado', 'Confirmado', 'Cerrado'], Monitoreo: ['Pendiente', 'Realizado', 'Cerrado'], 'Plan de acción': ['Pendiente', 'En ejecución', 'Completado', 'Validado'] },
};
const isV2Author = () => ['Administrador', 'Calidad', 'Jefe de Calidad', 'Monitor de Calidad'].includes(Q.actor?.role);
const qv2Param = data => new URLSearchParams(Object.entries(data).filter(([, value]) => value !== '' && value != null)).toString();
const qv2Date = value => value ? date(value) : '—';
const qv2KindView = kind => Object.keys(QV2.views).find(view => QV2.views[view] === kind);
const qv2DetailLabels = { category: 'Categoría', reason: 'Motivo', channel: 'Canal', immediate_action: 'Acción inmediata', responsible: 'Responsable', feedback_type: 'Tipo de feedback', modality: 'Modalidad', strengths: 'Fortalezas', improvements: 'Oportunidades de mejora', commitment: 'Compromiso', followup_at: 'Fecha de seguimiento', score: 'Puntaje', critical_failure: 'Error crítico', matrix_version_id: 'Versión de matriz', plan_type: 'Tipo de plan', objective: 'Objetivo', indicator: 'Indicador' };
const qv2Select = (name, label, list, value = '', blank = 'Seleccionar') => select(name, label, list, value, blank);
const qv2Action = (label, view) => `<button class="primary" type="button" data-view="${view}">${esc(label)}</button>`;

function qualityV2OpenSelector() {
 if (!isV2Author()) return notice('Solo el personal de Calidad puede crear registros');
 $('#qualityRecordDialog').showModal();
}
$('#closeRecordDialog').onclick = () => $('#qualityRecordDialog').close();
document.addEventListener('click', event => {
 const button = event.target.closest('[data-create-kind]');
 if (!button) return;
 if (!isV2Author()) return notice('Solo el personal de Calidad puede crear registros');
 $('#qualityRecordDialog').close();
 Q.view = `create-${qv2KindView(button.dataset.createKind)}`;
 render().catch(error => notice(error.message));
 window.scrollTo(0, 0);
});
$('#qualitySearch').addEventListener('keydown', event => {
 if (event.key !== 'Enter') return;
 event.preventDefault();
 Q.view = 'search'; Q.v2Filters = { q: event.target.value.trim() };
 render().catch(error => notice(error.message));
});

async function qualityV2EnhanceDashboard(version) {
 const supported = new Set(['from', 'to', 'campaign_id', 'supervisor_id', 'advisor_id']);
 const unsupported = Object.entries(Q.filters).some(([key, value]) => value && !supported.has(key));
 const current = $('#content');
 if (!current || version !== Q.renderVersion) return;
 const hero = `<section class="quality-hero"><div><small>CONTROL Y SEGUIMIENTO</small><strong>Gestiona la calidad de tu operación.</strong><p>Centraliza los registros de Calidad y sigue las acciones correctivas.</p></div><div class="quality-hero-actions">${isV2Author() ? '<button class="primary" id="qualityNewRecord">Nuevo registro</button>' : ''}<button class="secondary" data-view="history">Ver historial</button></div></section>`;
 current.insertAdjacentHTML('afterbegin', hero);
 $('#qualityNewRecord')?.addEventListener('click', qualityV2OpenSelector);
 if (unsupported) {
  current.insertAdjacentHTML('afterbegin', '<p class="quality-error">Los filtros de Mantra seleccionados no aplican a todos los registros de Calidad. Limpia esos filtros para ver los indicadores integrales.</p>');
  return;
 }
 try {
  const data = await api('/v2/summary?' + qv2Param(Q.filters));
  if (version !== Q.renderVersion) return;
  const cards = [['Incidencias', data.counts.Incidencia, 'incidents'], ['Feedbacks', data.counts.Feedback, 'feedbacks'], ['Monitoreos', data.counts.Monitoreo, 'monitorings'], ['Planes de acción', data.counts['Plan de acción'], 'plans'], ['Pendientes', data.pending, 'search'], [`Asesores reincidentes · ${data.recurrence_rule.days} días`, data.repeat_advisors, 'incidents'], ['Regularización promedio · horas', data.average_regularization_hours, 'incidents']];
  const trend = data.trend?.length ? `<h2 class="quality-section-title">Evolución diaria · registros nuevos</h2><section class="card chart"><div class="bars">${data.trend.map(item => `<div class="bar"><span>${esc(item.day)}</span><i style="width:${Math.max(2, item.count / Math.max(...data.trend.map(point => point.count)) * 100)}%"></i><b>${item.count}</b></div>`).join('')}</div></section>` : '';
  current.querySelector('.quality-hero').insertAdjacentHTML('afterend', `<h2 class="quality-section-title">Gestión integral · datos reales</h2><div class="quality-metric-grid">${cards.map(([label, count, view]) => `<button class="card quality-metric" type="button" data-view="${view}"><small>${esc(label)}</small><strong>${count == null ? '—' : esc(count)}</strong></button>`).join('')}</div>${trend}<h2 class="quality-section-title">Registros recientes</h2>${qualityV2Table(data.recent)}<h2 class="quality-section-title">Alertas de Mantra</h2>`);
  qualityV2WireDetails();
 } catch (error) { current.insertAdjacentHTML('afterbegin', `<p class="quality-error">Los indicadores nuevos aún no están disponibles: ${esc(error.message)}</p>`); }
}

async function qualityV2EnhanceHistory(version) {
 try {
  const data = await api('/v2/records?page=1');
  if (version !== Q.renderVersion) return;
  $('#content').insertAdjacentHTML('beforeend', `<h2 class="quality-section-title">Otros registros de Calidad</h2><p class="muted">Últimos ${data.rows.length} de ${data.total} registros.</p>${qualityV2Table(data.rows, false)}`);
  qualityV2WireDetails();
 } catch (error) { $('#content').insertAdjacentHTML('beforeend', `<p class="quality-error">Historial integral no disponible: ${esc(error.message)}</p>`); }
}

function qualityV2Table(records, compact = false) {
 if (!records?.length) return '<div class="card quality-empty">Todavía no hay registros para mostrar.</div>';
 return `<div class="table-wrap quality-v2-list"><table><thead><tr><th>Código</th><th>Fecha</th><th>Tipo</th><th>Título</th><th>Estado</th>${compact ? '' : '<th>Acción</th>'}</tr></thead><tbody>${records.map(record => `<tr><td>${esc(record.code)}</td><td>${qv2Date(record.created_at)}</td><td>${esc(record.kind)}</td><td>${esc(record.title)}</td><td><span class="quality-v2-state">${esc(record.state)}</span></td>${compact ? '' : `<td><button type="button" data-v2-detail="${esc(record.id)}">Ver detalle</button></td>`}</tr>`).join('')}</tbody></table></div>`;
}
function qualityV2WireDetails() { $$('[data-v2-detail]').forEach(button => button.onclick = () => qualityV2Detail(button.dataset.v2Detail).catch(error => notice(error.message))); }

async function qualityV2Render(view, version) {
 if (view === 'v2dashboard') return qualityV2Dashboard(version);
 if (QV2.views[view] || view === 'search') return qualityV2List(view, version);
 if (view.startsWith('create-') && QV2.views[view.slice(7)]) return qualityV2Form(QV2.views[view.slice(7)]);
 if (view === 'matrices') return qualityV2Matrices();
 if (view === 'training') return qualityV2Training();
 if (view === 'v2-detail' && Q.v2CurrentId) return qualityV2Detail(Q.v2CurrentId);
 $('#content').innerHTML = '<p class="quality-error">Sección no disponible.</p>';
}

async function qualityV2Dashboard(version) {
 const data = await api('/v2/summary');
 if (version !== Q.renderVersion) return;
 const cards = [['Incidencias', data.counts.Incidencia, 'incidents'], ['Feedbacks', data.counts.Feedback, 'feedbacks'], ['Monitoreos', data.counts.Monitoreo, 'monitorings'], ['Planes de acción', data.counts['Plan de acción'], 'plans'], ['Pendientes', data.pending, 'search'], ['Asesores reincidentes', data.repeat_advisors, 'incidents'], ['Regularización promedio · horas', data.average_regularization_hours, 'incidents']];
 $('#content').innerHTML = title('Centro de Calidad', 'Registra, comunica y da seguimiento a las oportunidades de mejora') + `<section class="quality-hero"><div><small>CONTROL Y SEGUIMIENTO</small><strong>Gestiona la calidad de tu operación.</strong><p>Centraliza los registros de Calidad y realiza el seguimiento de las acciones correctivas.</p></div><div class="quality-hero-actions"><button class="primary" id="qualityNewRecord">Nuevo registro</button><button class="secondary" data-view="incidents">Ver incidencias</button></div></section><h2 class="quality-section-title">Indicadores de los registros nuevos</h2><div class="quality-metric-grid">${cards.map(([label, value, view]) => `<button class="card quality-metric" type="button" data-view="${view}"><small>${esc(label)}</small><strong>${value == null ? '—' : esc(value)}</strong></button>`).join('')}</div><h2 class="quality-section-title">Registros recientes</h2>${qualityV2Table(data.recent)}`;
 $('#qualityNewRecord').onclick = qualityV2OpenSelector;
 qualityV2WireDetails();
}

async function qualityV2List(view, version = ++Q.renderVersion) {
 const kind = QV2.views[view] || '';
 const filters = { ...(Q.v2Filters || {}), kind };
 const data = await api('/v2/records?' + qv2Param(filters));
 if (version !== Q.renderVersion) return;
 const titleText = kind ? QV2.labels[kind] : 'Buscar registros';
 const action = isV2Author() && kind ? qv2Action('Nuevo registro', `create-${view}`) : '';
 $('#content').innerHTML = title(titleText, 'Registros operativos de Calidad · hora de Lima', action) + `<form id="qualityV2Filters" class="filters">${qv2Select('state', 'Estado', kind ? QV2.states[kind] : [...new Set(Object.values(QV2.states).flat())], filters.state || '', 'Todos')}${qv2Select('campaign_id', 'Campaña', Q.campaigns || [], filters.campaign_id || '', 'Todas')}${qv2Select('advisor_id', 'Asesor', Q.advisors || [], filters.advisor_id || '', 'Todos')}${field('from', 'Desde', 'date', filters.from?.slice(0, 10) || '')}${field('to', 'Hasta', 'date', filters.to?.slice(0, 10) || '')}${field('q', 'Buscar', 'search', filters.q || '')}<button class="primary">Filtrar</button><button type="button" id="clearV2Filters">Limpiar</button></form><div class="row pagination"><p class="muted">${data.total} registros · página ${data.page} de ${Math.max(1, Math.ceil(data.total / data.size))}</p><button type="button" id="exportV2">Descargar Excel</button></div>${qualityV2Table(data.rows)}<div class="row pagination"><button id="v2Prev" ${data.page <= 1 ? 'disabled' : ''}>Anterior</button><button id="v2Next" ${data.page * data.size >= data.total ? 'disabled' : ''}>Siguiente</button></div>`;
 $('#qualityV2Filters').onsubmit = event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.target));
  if (values.from) values.from += 'T00:00:00-05:00';
  if (values.to) values.to += 'T23:59:59.999-05:00';
  Q.v2Filters = values; qualityV2List(view).catch(error => notice(error.message));
 };
 $('#clearV2Filters').onclick = () => { Q.v2Filters = {}; qualityV2List(view).catch(error => notice(error.message)); };
 $('#exportV2').onclick = async () => { try { download(await api('/v2/records/export?' + qv2Param(filters), { blob: true }), 'registros-calidad.xlsx'); } catch (error) { notice(error.message); } };
 $('#v2Prev').onclick = () => { Q.v2Filters = { ...filters, page: Number(data.page) - 1 }; qualityV2List(view).catch(error => notice(error.message)); };
 $('#v2Next').onclick = () => { Q.v2Filters = { ...filters, page: Number(data.page) + 1 }; qualityV2List(view).catch(error => notice(error.message)); };
 qualityV2WireDetails();
}

function qualityV2KindFields(kind, matrices = [], config = {}) {
 if (kind === 'Incidencia') return `<div class="grid">${qv2Select('category', 'Categoría', config.incident_categories || [])}${field('reason', 'Motivo', 'text', '', 'required maxlength="200"')}</div><div class="grid">${field('channel', 'Canal o aplicativo', 'text', '', 'required maxlength="120"')}${qv2Select('criticality', 'Criticidad', config.criticalities || [])}</div>${field('immediate_action', 'Acción inmediata', 'text', '', 'maxlength="2000"')}${field('responsible', 'Responsable de atención', 'text', '', 'maxlength="150"')}`;
 if (kind === 'Feedback') return `<div class="grid">${qv2Select('feedback_type', 'Tipo', config.feedback_types || [])}${qv2Select('modality', 'Modalidad', config.modalities || [])}</div>${field('strengths', 'Fortalezas', 'text', '', 'maxlength="2000"')}${field('improvements', 'Oportunidades de mejora', 'text', '', 'required maxlength="2000"')}${field('commitment', 'Compromiso', 'text', '', 'required maxlength="2000"')}${field('followup_at', 'Seguimiento', 'datetime-local')}`;
 if (kind === 'Monitoreo') {
  const published = matrices.flatMap(matrix => matrix.versions.filter(version => version.published_at).map(version => ({ id: version.id, name: `${matrix.name} · ${matrix.channel} · v${version.version}` })));
  return `${qv2Select('matrix_version_id', 'Matriz publicada', published)}<div id="qualityCriteria"></div>${field('strengths', 'Fortalezas', 'text', '', 'maxlength="2000"')}${field('improvements', 'Oportunidades de mejora', 'text', '', 'maxlength="2000"')}`;
 }
 return `<div class="grid">${qv2Select('campaign_id', 'Campaña', Q.campaigns || [])}${qv2Select('plan_type', 'Tipo de plan', ['Correctivo', 'Preventivo', 'Reforzamiento'])}</div>${field('objective', 'Objetivo', 'text', '', 'required maxlength="2000"')}${field('indicator', 'Indicador de cumplimiento', 'text', '', 'required maxlength="500"')}${field('responsible', 'Responsable', 'text', '', 'required maxlength="150"')}<h3>Actividades</h3><div id="qualityTaskRows"></div><button id="addQualityTask" type="button">Añadir actividad</button>`;
}

async function qualityV2Form(kind) {
 if (!isV2Author()) throw Error('No tienes permiso para crear registros');
 const [matrices, config] = await Promise.all([kind === 'Monitoreo' ? api('/v2/matrices') : [], api('/v2/settings')]);
 const view = qv2KindView(kind);
 $('#content').innerHTML = title(`Registrar ${kind.toLowerCase()}`, 'Formulario especializado · Centro de Calidad', `<button data-view="${view}">Volver a ${QV2.labels[kind].toLowerCase()}</button>`) + `<form id="qualityV2Form" class="quality-v2-form"><input type="hidden" name="request_key" value="${crypto.randomUUID()}"><section class="card"><h2>Datos del registro</h2><div class="grid">${field('title', 'Título', 'text', '', 'required minlength="3" maxlength="200"')}${qv2Select('advisor_id', kind === 'Plan de acción' ? 'Asesor (opcional)' : 'Asesor', Q.advisors || [])}</div><label>Descripción<textarea name="description" required minlength="3" maxlength="5000"></textarea></label><div class="grid">${field('happened_at', 'Fecha y hora (Lima)', 'datetime-local', now(), 'required')}${field('due_at', 'Fecha límite', 'datetime-local')}</div></section><section class="card"><h2>${esc(kind)}</h2>${qualityV2KindFields(kind, matrices, config)}</section><section class="card"><h2>Evidencias</h2><label class="quality-v2-evidence">Adjuntar capturas PNG, JPEG o WEBP (hasta 5 de 5 MB)<input type="file" name="evidence" multiple accept="image/png,image/jpeg,image/webp"></label><small id="qualityEvidenceCount">Sin archivos seleccionados</small></section><div class="row"><button class="primary" id="saveQualityV2" type="submit">Guardar ${esc(kind.toLowerCase())}</button><button type="button" data-view="${view}">Cancelar</button></div></form>`;
 const form = $('#qualityV2Form');
 form.elements.evidence.onchange = event => { const files = [...event.target.files]; $('#qualityEvidenceCount').textContent = files.length ? files.map(file => file.name).join(', ') : 'Sin archivos seleccionados'; };
 if (kind === 'Plan de acción') {
  const add = () => $('#qualityTaskRows').insertAdjacentHTML('beforeend', `<div class="quality-task-row">${field('task_title', 'Actividad', 'text', '', 'required minlength="3"')}${field('task_responsible', 'Responsable', 'text')}${field('task_due', 'Fecha límite', 'datetime-local')}<button type="button" class="removeQualityTask" aria-label="Quitar actividad">×</button></div>`);
  $('#addQualityTask').onclick = add; add();
  $('#qualityTaskRows').onclick = event => { if (event.target.matches('.removeQualityTask') && $$('.quality-task-row').length > 1) event.target.closest('.quality-task-row').remove(); };
 }
 if (kind === 'Monitoreo') {
  const show = () => {
   const version = matrices.flatMap(matrix => matrix.versions).find(item => item.id === form.elements.matrix_version_id.value);
   $('#qualityCriteria').innerHTML = version ? `<h3>Criterios · versión ${version.version}</h3>${version.criteria.map(criterion => `<div class="quality-criterion-row"><strong>${esc(criterion.label)}${criterion.critical ? ' · crítico' : ''}</strong><label>Puntos (máx. ${criterion.max})<input type="number" data-criterion="${esc(criterion.id)}" min="0" max="${criterion.max}" step="0.01" required></label><label class="check"><input type="checkbox" data-na="${esc(criterion.id)}">No aplica</label></div>`).join('')}` : '<p class="muted">Selecciona una matriz publicada.</p>';
   $$('[data-na]').forEach(box => box.onchange = () => { const score = [...$$('[data-criterion]')].find(input => input.dataset.criterion === box.dataset.na); score.disabled = box.checked; score.required = !box.checked; if (box.checked) score.value = ''; });
  }; form.elements.matrix_version_id.onchange = show; show();
 }
 form.onsubmit = async event => {
  event.preventDefault(); const button = $('#saveQualityV2'); if (button.disabled) return; button.disabled = true;
  try {
   const values = Object.fromEntries(new FormData(form)); delete values.evidence;
   values.kind = kind;
   for (const key of ['happened_at', 'due_at', 'followup_at']) if (values[key]) values[key] = iso(values[key]);
   if (kind === 'Plan de acción') values.tasks = $$('.quality-task-row').map(row => ({ title: row.querySelector('[name=task_title]').value, responsible: row.querySelector('[name=task_responsible]').value, due_at: iso(row.querySelector('[name=task_due]').value) }));
   if (kind === 'Monitoreo') values.scores = $$('[data-criterion]').map(input => ({ id: input.dataset.criterion, value: input.value, not_applicable: [...$$('[data-na]')].find(box => box.dataset.na === input.dataset.criterion)?.checked || false }));
   const body = new FormData(); body.append('data', JSON.stringify(values));
   for (const file of form.elements.evidence.files) body.append('evidence', file, file.name);
   const saved = await api('/v2/records', { method: 'POST', body });
   notice(saved.duplicate ? 'Registro existente recuperado' : 'Registro guardado');
   await qualityV2Detail(saved.record.id);
  } catch (error) { notice(error.message); button.disabled = false; }
 };
}

async function qualityV2Detail(recordId) {
 Q.v2CurrentId = recordId; Q.view = 'v2-detail';
 const record = await api(`/v2/records/${encodeURIComponent(recordId)}`);
 const view = qv2KindView(record.kind);
 const details = Object.entries(record.details || {}).filter(([key, value]) => !['matrix_snapshot', 'scores', 'matrix_version_id'].includes(key) && value !== '' && value != null).map(([key, value]) => `<p><strong>${esc(qv2DetailLabels[key] || key.replaceAll('_', ' '))}:</strong> ${esc(typeof value === 'boolean' ? value ? 'Sí' : 'No' : typeof value === 'object' ? JSON.stringify(value) : value)}</p>`).join('');
 const sequence = QV2.states[record.kind] || [];
 const next = sequence[sequence.indexOf(record.state) + 1];
 $('#content').innerHTML = title(record.code, `${record.kind} · ${qv2Date(record.created_at)}`, `<button data-view="${view}">Volver</button>`) + `<div class="quality-detail"><section class="card"><span class="quality-v2-state">${esc(record.state)}</span><h2>${esc(record.title)}</h2><p>${esc(record.description)}</p><p class="muted">ID: ${esc(record.id)} · Versión: ${record.version}</p>${details}${record.kind === 'Monitoreo' ? `<p><strong>Resultado:</strong> ${esc(record.details.score)}% ${record.details.critical_failure ? '· error crítico' : ''}</p>` : ''}${record.tasks.length ? `<h3>Actividades del plan</h3>${record.tasks.map(task => `<div class="row"><span>${esc(task.title)} · ${task.done_at ? 'Completada' : 'Pendiente'}</span>${!task.done_at && !['Asesor', 'Formador'].includes(Q.actor.role) ? `<button data-v2-task="${esc(task.id)}">Marcar completada</button>` : ''}</div>`).join('')}` : ''}<h3>Historial de cambios</h3><ul class="timeline">${record.events.map(event => `<li><strong>${esc(event.action)} · ${esc(event.actor_name)}</strong><small> ${qv2Date(event.created_at)}</small><p>${esc(event.note)}</p></li>`).join('')}</ul></section><aside class="card"><h2>Seguimiento</h2>${next && !['Asesor', 'Formador'].includes(Q.actor.role) && !(['Supervisor', 'Monitor de Calidad'].includes(Q.actor.role) && ['Cerrada', 'Cerrado', 'Validado'].includes(next)) ? `<form id="qualityTransition"><p>Siguiente estado: <strong>${esc(next)}</strong></p><label>Comentario<textarea name="note" required maxlength="2000"></textarea></label><button class="primary">Actualizar estado</button></form>` : '<p class="muted">Sin cambios de estado disponibles.</p>'}<h3>Evidencias privadas</h3>${record.evidence.length ? record.evidence.map(file => `<button type="button" data-v2-evidence="${esc(file.id)}">Descargar ${esc(file.filename)}</button>`).join('') : '<p class="muted">Sin evidencias.</p>'}<h3>Registros relacionados</h3>${record.links.map(link => `<p>${esc(link.target_kind)} · ${esc(link.target_id)}</p>`).join('') || '<p class="muted">Sin relaciones.</p>'}${isV2Author() ? `<form id="qualityLinkForm">${qv2Select('target_kind', 'Tipo', ['Alerta', ...Object.values(QV2.views)])}${field('target_id', 'ID del registro relacionado', 'text', '', 'required')}<button>Vincular</button></form>` : ''}${['Administrador', 'Jefe de Calidad'].includes(Q.actor.role) ? `<h3>Formación recomendada</h3>${record.recommendations.map(item => `<p>Curso ${item.course_id}: ${esc(item.reason)}</p>`).join('')}<form id="qualityRecommendation"><label>Curso publicado<select name="course_id" id="qualityCourseSelect"></select></label>${field('reason', 'Motivo de recomendación', 'text', '', 'required maxlength="1000"')}<button>Recomendar curso</button></form>` : ''}</aside></div>`;
 if ($('#qualityTransition')) $('#qualityTransition').onsubmit = async event => { event.preventDefault(); const button = event.submitter; button.disabled = true; try { await api(`/v2/records/${record.id}/transition`, json('POST', { state: next, version: record.version, note: event.target.elements.note.value })); notice('Estado actualizado'); await qualityV2Detail(record.id); } catch (error) { notice(error.message); button.disabled = false; } };
 $$('[data-v2-task]').forEach(button => button.onclick = async () => { button.disabled = true; try { await api(`/v2/records/${record.id}/tasks/${button.dataset.v2Task}/complete`, json('POST', { note: 'Actividad completada' })); await qualityV2Detail(record.id); } catch (error) { notice(error.message); button.disabled = false; } });
 $$('[data-v2-evidence]').forEach(button => button.onclick = async () => { try { download(await api(`/v2/evidence/${button.dataset.v2Evidence}`, { blob: true }), 'evidencia.png'); } catch (error) { notice(error.message); } });
 if ($('#qualityLinkForm')) $('#qualityLinkForm').onsubmit = async event => { event.preventDefault(); const button = event.submitter; button.disabled = true; try { await api(`/v2/records/${record.id}/links`, json('POST', Object.fromEntries(new FormData(event.target)))); await qualityV2Detail(record.id); } catch (error) { notice(error.message); button.disabled = false; } };
 if ($('#qualityRecommendation')) {
  api('/v2/courses').then(courses => { $('#qualityCourseSelect').innerHTML = options(courses); }).catch(() => { $('#qualityCourseSelect').innerHTML = '<option value="">Catálogo no disponible</option>'; });
  $('#qualityRecommendation').onsubmit = async event => { event.preventDefault(); const button = event.submitter; button.disabled = true; try { await api(`/v2/records/${record.id}/recommendations`, json('POST', Object.fromEntries(new FormData(event.target)))); await qualityV2Detail(record.id); } catch (error) { notice(error.message); button.disabled = false; } };
 }
 window.scrollTo(0, 0);
}

async function qualityV2Advisor(advisorId) {
 const data = await api(`/v2/advisors/${encodeURIComponent(advisorId)}/history`);
 Q.view = 'advisor-detail';
 const person = data.advisor;
 $('#content').innerHTML = title(person.name, `Ficha de Calidad · ${person.identifier}`, '<button data-view="advisors">Volver a asesores</button>') + `<div class="quality-metric-grid">${[['Alertas', data.alert_count], ...Object.entries(data.counts)].map(([label, count]) => `<article class="card quality-metric"><small>${esc(label)}</small><strong>${count}</strong></article>`).join('')}</div><h2 class="quality-section-title">Línea de tiempo</h2>${data.timeline.length ? `<div class="card"><ul class="timeline">${data.timeline.map(item => `<li>${qv2Date(item.created_at)} · ${esc(item.kind)} · ${esc(item.code)} · ${esc(item.state)}</li>`).join('')}</ul></div>` : '<div class="card quality-empty">Sin intervenciones registradas.</div>'}<p class="muted">La información académica se añadirá cuando exista una relación autorizada entre el catálogo operativo y los usuarios del LMS.</p>`;
 window.scrollTo(0, 0);
}

async function qualityV2Matrices() {
 if (!['Administrador', 'Jefe de Calidad'].includes(Q.actor.role)) throw Error('Solo la jefatura configura matrices');
 const matrices = await api('/v2/matrices');
 $('#content').innerHTML = title('Matrices de monitoreo', 'Versiones publicadas e inmutables') + `<div class="grid"><section class="card"><h2>Crear matriz</h2><form id="qualityMatrixForm">${qv2Select('campaign_id', 'Campaña', Q.campaigns || [])}${field('name', 'Nombre', 'text', '', 'required maxlength="150"')}${qv2Select('channel', 'Canal', ['Llamada', 'Conversación escrita', 'Gestión de leads', 'Proceso comercial', 'Procedimiento operativo'])}<button class="primary">Crear matriz</button></form></section><section class="card"><h2>Publicar nueva versión</h2><form id="qualityVersionForm">${qv2Select('matrix_id', 'Matriz', matrices)}<div id="qualityCriterionRows"></div><button type="button" id="addCriterion">Añadir criterio</button><button class="primary">Publicar versión</button></form></section></div><h2 class="quality-section-title">Matrices disponibles</h2>${matrices.length ? `<div class="table-wrap"><table><thead><tr><th>Matriz</th><th>Canal</th><th>Versiones</th></tr></thead><tbody>${matrices.map(matrix => `<tr><td>${esc(matrix.name)}</td><td>${esc(matrix.channel)}</td><td>${matrix.versions.map(version => `v${version.version}`).join(', ') || '—'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card quality-empty">Aún no hay matrices.</div>'}`;
 $('#qualityMatrixForm').onsubmit = async event => { event.preventDefault(); const button = event.submitter; button.disabled = true; try { await api('/v2/matrices', json('POST', Object.fromEntries(new FormData(event.target)))); notice('Matriz creada'); await qualityV2Matrices(); } catch (error) { notice(error.message); button.disabled = false; } };
 const add = () => $('#qualityCriterionRows').insertAdjacentHTML('beforeend', `<div class="quality-criterion-row">${field('label', 'Criterio', 'text', '', 'required')}${field('weight', 'Peso', 'number', 100, 'required min="1" max="100"')}${field('max', 'Escala máxima', 'number', 5, 'required min="1" max="100"')}<label class="check"><input type="checkbox" name="critical">Crítico</label></div>`);
 $('#addCriterion').onclick = add; add();
 $('#qualityVersionForm').onsubmit = async event => { event.preventDefault(); const button = event.submitter; button.disabled = true; try { const criteria = $$('#qualityCriterionRows .quality-criterion-row').map((row, index) => ({ id: String(index + 1), label: row.querySelector('[name=label]').value, weight: Number(row.querySelector('[name=weight]').value), max: Number(row.querySelector('[name=max]').value), critical: row.querySelector('[name=critical]').checked })); await api(`/v2/matrices/${event.target.elements.matrix_id.value}/versions`, json('POST', { criteria })); notice('Versión de matriz publicada'); await qualityV2Matrices(); } catch (error) { notice(error.message); button.disabled = false; } };
}

async function qualityV2EnhanceConfig(version) {
 if (!isAdmin()) return;
 try {
  const [config, access] = await Promise.all([api('/v2/settings'), api('/v2/access')]);
  if (version !== Q.renderVersion) return;
  const labels = { incident_categories: 'Categorías de incidencias', feedback_types: 'Tipos de feedback', modalities: 'Modalidades', criticalities: 'Niveles de criticidad' };
  $('#content').insertAdjacentHTML('beforeend', `<h2 class="quality-section-title">Configuración de los registros nuevos</h2><div class="grid">${Object.entries(labels).map(([key, label]) => `<section class="card"><h3>${label}</h3><form data-v2-setting="${key}"><label>Una opción por línea<textarea name="items" rows="6" required>${esc((config[key] || []).join('\n'))}</textarea></label><button class="primary">Guardar</button></form></section>`).join('')}<section class="card"><h3>Reincidencia</h3><form data-v2-setting="recurrence">${field('occurrences', 'Ocurrencias', 'number', config.recurrence.occurrences, 'min="2" max="100" required')}${field('days', 'Período (días)', 'number', config.recurrence.days, 'min="1" max="365" required')}<button class="primary">Guardar</button></form></section><section class="card"><h3>Perfiles exclusivos de Calidad</h3><form id="qualityV2Access">${qv2Select('user_id', 'Usuario interno', access.users.map(user => ({ id: user.id, name: `${user.Nombres} · ${user.usuario}` })))}${qv2Select('profile', 'Perfil', ['Jefe de Calidad', 'Monitor de Calidad', 'Formador'])}${qv2Select('campaign_id', 'Campaña para monitor o formador', access.campaigns)}<label class="check"><input type="checkbox" name="active" checked>Acceso activo</label><button class="primary">Guardar perfil</button></form><div id="qualityV2AccessList">${access.members.map(member => `<p>${esc(access.users.find(user => user.id === member.user_id)?.Nombres || member.user_id)} · ${esc(member.profile)} · ${member.active ? 'Activo' : 'Inactivo'}</p>`).join('') || '<p class="muted">Sin perfiles adicionales.</p>'}</div></section></div>`);
  $('#qualityV2Access').onsubmit = async event => { event.preventDefault(); const button = event.submitter; button.disabled = true; try { const data = Object.fromEntries(new FormData(event.target)); await api('/v2/access', json('PUT', { ...data, active: event.target.elements.active.checked })); notice('Perfil guardado'); await render(); } catch (error) { notice(error.message); } finally { button.disabled = false; } };
  $$('[data-v2-setting]').forEach(form => form.onsubmit = async event => {
   event.preventDefault(); const button = event.submitter; button.disabled = true;
   try {
    const key = form.dataset.v2Setting;
    const body = key === 'recurrence' ? { occurrences: Number(form.elements.occurrences.value), days: Number(form.elements.days.value) } : { items: form.elements.items.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean) };
    await api(`/v2/settings/${key}`, json('PUT', body)); notice('Configuración de Calidad guardada');
   } catch (error) { notice(error.message); } finally { button.disabled = false; }
  });
 } catch (error) { $('#content').insertAdjacentHTML('beforeend', `<p class="quality-error">Configuración nueva no disponible: ${esc(error.message)}</p>`); }
}

async function qualityV2Training() {
 const needs = await api('/v2/training-needs');
 $('#content').innerHTML = title('Necesidades formativas', 'Recomendaciones de Calidad para Formación · acceso de solo lectura') + (needs.length ? `<div class="table-wrap quality-v2-list"><table><thead><tr><th>Fecha</th><th>Caso</th><th>Título</th><th>Curso</th><th>Motivo</th><th>Estado</th></tr></thead><tbody>${needs.map(item => `<tr><td>${qv2Date(item.created_at)}</td><td>${esc(item.code)}</td><td>${esc(item.title)}</td><td>${esc(item.course_id)}</td><td>${esc(item.reason)}</td><td>${esc(item.status)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card quality-empty">No hay recomendaciones formativas para tu campaña.</div>');
}
