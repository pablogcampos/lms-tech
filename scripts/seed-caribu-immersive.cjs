// Idempotent, production-only content seed. Runs inside the pre-deploy migration transaction.
const crypto = require('node:crypto');
const sanitize = require('sanitize-html');
const BANK = require('./caribu-bank.cjs');
const { validate } = require('../src/services/immersive-feedback.service');

const COURSE = 'Migración de Pre a Post | Movistar Caribú';
const MODULE = 'Producto, promociones y proceso de venta';
const TITLE = 'Evaluación inmersiva Caribú';
const LEGACY_TITLE = 'Evaluación de conocimientos Caribú';
const LESSONS = ['Conocimiento de producto y promociones Caribú', 'Proceso de llamada comercial Caribú'];

function requireOne(rows, label) {
  if (rows.length !== 1) throw new Error(`Caribú: se esperaba un único ${label}; encontrados ${rows.length}`);
  return rows[0];
}

function feedbackFor(question, optionIndex) {
  const [enunciado, alternatives, correct, explanation] = question;
  const right = optionIndex === correct - 1;
  const chosen = alternatives[optionIndex];
  const answer = alternatives[correct - 1];
  return validate({
    resultado: right ? 'correcto' : 'incorrecto',
    mensaje_inicial: right ? '¡Correcto! Revisemos por qué.' : 'Revisemos esta respuesta juntos.',
    concepto: enunciado.slice(0, 300),
    narracion: right ? `Elegiste «${chosen}». ${explanation}` : `Elegiste «${chosen}». La respuesta correcta es «${answer}». ${explanation}`,
    palabras_clave: [answer.slice(0, 60)],
    elementos: [
      { tipo: right ? 'texto' : 'comparacion', texto: right ? `Respuesta: ${answer}` : `Tu elección: ${chosen}`, pose: 'explicacion' },
      { tipo: 'texto', texto: right ? explanation : `Respuesta correcta: ${answer}`, pose: 'enfasis' },
    ],
    mensaje_final: right ? 'Muy bien. Continúa con la siguiente pregunta.' : 'Toma nota de la explicación y continúa.',
    requiere_revision: false,
    nota_revision: 'Basado en la explicación proporcionada por el instructor en el banco de preguntas.',
  });
}

function sourceHash(courseName, material, question, alternative) {
  return crypto.createHash('sha256').update(JSON.stringify({
    curso: courseName, material, pregunta: question.enunciado, tipo: question.tipo,
    recurso: null, opciones: question.opciones.map(o => [o.texto, o.es_correcta]),
    alternativa: alternative.texto, explicacion: question.explicacion,
  })).digest('hex');
}

async function seed(client) {
  if (BANK.length !== 10 || BANK.some(q => q[1].length !== 3 || q[2] < 1 || q[2] > 3)) throw new Error('Caribú: banco inválido');
  const courseMatches = (await client.query('select id,nombre,creado_por from public.cursos where nombre=$1', [COURSE])).rows;
  if (!courseMatches.length) {
    const candidates = (await client.query("select id,nombre from public.cursos where nombre ilike '%carib%' order by id limit 20")).rows;
    throw new Error(`Caribú: curso exacto ausente; candidatos ${JSON.stringify(candidates)}`);
  }
  const course = requireOne(courseMatches, 'curso');
  const moduleMatches = (await client.query('select id,nombre from public.modulos where curso_id=$1 and nombre in ($2,$3)', [course.id, MODULE, `Módulo 1: ${MODULE}`])).rows;
  if (!moduleMatches.length) throw new Error(`Caribú: módulo ausente; módulos ${JSON.stringify((await client.query('select id,nombre from public.modulos where curso_id=$1 order by id', [course.id])).rows)}`);
  const module = requireOne(moduleMatches, 'módulo');
  const lessons = (await client.query('select id,titulo,orden,tipo_contenido from public.lecciones where modulo_id=$1 order by orden,id', [module.id])).rows;
  if (lessons.length !== 2 || lessons.some((l,i) => l.titulo !== LESSONS[i] || l.tipo_contenido !== 'HTML')) throw new Error(`Caribú: los dos pasos HTML no coinciden: ${JSON.stringify(lessons)}`);
  const existing = (await client.query('select id,titulo,estado,modalidad,curso_id,modulo_id,leccion_id,ubicacion,orden from public.evaluaciones where modulo_id=$1 for update', [module.id])).rows;
  if (existing.some(e => ![TITLE,LEGACY_TITLE].includes(e.titulo)) || existing.filter(e => e.titulo === TITLE).length > 1 || existing.filter(e => e.titulo === LEGACY_TITLE).length > 1) throw new Error(`Caribú: evaluaciones ambiguas en el módulo ${module.id}`);
  let evaluation = existing.find(e => e.titulo === TITLE);
  if (evaluation && (evaluation.modalidad !== 'Inmersiva' || evaluation.estado !== 'Borrador' || Number(evaluation.leccion_id) !== Number(lessons[1].id))) {
    const attempts = (await client.query('select count(*)::int as n from public.evaluacion_intentos where evaluacion_id=$1', [evaluation.id])).rows[0].n;
    throw new Error(`Caribú: evaluación existente ${JSON.stringify(evaluation)}, intentos ${attempts}; no se modificó`);
  }
  if (!evaluation) {
    const order = (await client.query(`select max(orden) as n from (
      select orden from public.lecciones where modulo_id=$1 union all
      select orden from public.evaluaciones where modulo_id=$1 union all
      select orden from public.foros_evaluables where modulo_id=$1
    ) items`, [module.id])).rows[0].n;
    evaluation = (await client.query(`insert into public.evaluaciones
      (curso_id,modulo_id,leccion_id,orden,titulo,descripcion,ubicacion,estado,modalidad,retroalimentacion_momento,
       intentos_permitidos,puntaje_minimo,tiempo_limite_min,obligatoria,bloquea_avance,condicion_desbloqueo,
       permitir_reintentos,mostrar_resultado,mostrar_correctas,permitir_retroalimentacion,creado_por)
      values ($1,$2,$3,$4,$5,$6,'DespuesPaso','Borrador','Inmersiva','Inmediata',2,80,10,true,true,'Aprobar',true,true,true,true,$7)
      returning id,titulo,estado,modalidad,curso_id,modulo_id,leccion_id,ubicacion,orden`,
      [course.id,module.id,lessons[1].id,Number(order || 0)+1,TITLE,'Demuestra tus conocimientos sobre los productos, promociones y proceso de llamada comercial de Movistar Caribú.',course.creado_por])).rows[0];
  }
  const previous = (await client.query('select id,enunciado,tipo,puntaje,explicacion,recurso_url,orden,activo from public.evaluacion_preguntas where evaluacion_id=$1 order by orden', [evaluation.id])).rows;
  if (previous.length && previous.length !== BANK.length) throw new Error(`Caribú: la evaluación ${evaluation.id} ya contiene preguntas distintas`);
  const questionRows = [];
  for (let qi=0;qi<BANK.length;qi++) {
    const [enunciado, alternatives, correct, explanation] = BANK[qi];
    const previousQuestion = previous[qi];
    if (previousQuestion && (previousQuestion.enunciado !== enunciado || previousQuestion.explicacion !== explanation || previousQuestion.tipo !== 'OpcionUnica' || Number(previousQuestion.puntaje) !== 1 || previousQuestion.recurso_url || !previousQuestion.activo || Number(previousQuestion.orden) !== qi+1)) throw new Error(`Caribú: pregunta ${qi+1} existente diferente`);
    const question = previousQuestion || (await client.query(`insert into public.evaluacion_preguntas (evaluacion_id,enunciado,tipo,puntaje,explicacion,orden,activo)
      values ($1,$2,'OpcionUnica',1,$3,$4,true) returning id,enunciado,tipo,explicacion,recurso_url,orden`, [evaluation.id,enunciado,explanation,qi+1])).rows[0];
    const options = (await client.query('select id,texto,es_correcta,orden from public.evaluacion_opciones where pregunta_id=$1 order by orden', [question.id])).rows;
    if (options.length && (options.length !== 3 || options.some((o,oi) => o.texto !== alternatives[oi] || o.es_correcta !== (oi===correct-1) || Number(o.orden)!==oi+1))) throw new Error(`Caribú: alternativas existentes diferentes en pregunta ${qi+1}`);
    if (!options.length) for (let oi=0;oi<3;oi++) options.push((await client.query('insert into public.evaluacion_opciones (pregunta_id,texto,es_correcta,orden) values ($1,$2,$3,$4) returning id,texto,es_correcta,orden', [question.id,alternatives[oi],oi===correct-1,oi+1])).rows[0]);
    questionRows.push({ ...question, opciones: options });
  }
  const allLessons = (await client.query(`select l.titulo,l.descripcion,l.contenido_texto,l.contenido_html from public.lecciones l
    join public.modulos m on m.id=l.modulo_id where m.curso_id=$1 order by l.id`, [course.id])).rows;
  const material = allLessons.map(l => [l.titulo,l.descripcion,l.contenido_texto,sanitize(l.contenido_html||'',{allowedTags:[],allowedAttributes:{}})].filter(Boolean).join(' — ')).join('\n').slice(0,12000);
  for (let qi=0;qi<questionRows.length;qi++) for (let oi=0;oi<3;oi++) {
    const q = questionRows[qi], option = q.opciones[oi];
    const hash = sourceHash(course.nombre,material,q,option);
    const content = feedbackFor(BANK[qi],oi);
    await client.query(`insert into public.evaluacion_feedback_ia (evaluacion_id,pregunta_orden,opcion_orden,source_hash,contenido,estado)
      values ($1,$2,$3,$4,$5::jsonb,'Aprobada') on conflict (evaluacion_id,pregunta_orden,opcion_orden) do nothing`,
      [evaluation.id,qi+1,oi+1,hash,JSON.stringify(content)]);
  }
  const feedback = (await client.query('select pregunta_orden,opcion_orden,source_hash,estado from public.evaluacion_feedback_ia where evaluacion_id=$1', [evaluation.id])).rows;
  if (feedback.length !== 30 || feedback.some(row => row.estado !== 'Aprobada' || row.source_hash !== sourceHash(course.nombre,material,questionRows[row.pregunta_orden-1],questionRows[row.pregunta_orden-1]?.opciones[row.opcion_orden-1]))) throw new Error(`Caribú: retroalimentaciones incompletas o desactualizadas para evaluación ${evaluation.id}`);
  console.log(`Caribú: evaluación inmersiva ${evaluation.id} en borrador, curso ${course.id}, módulo ${module.id}, 10 preguntas, 30 retroalimentaciones aprobadas.`);
  return { evaluationId: evaluation.id, courseId: course.id, moduleId: module.id, questions: 10, feedback: 30 };
}

module.exports = { seed, feedbackFor, sourceHash };
