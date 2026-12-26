const { seed } = require('./seed-caribu-immersive.cjs');

async function publish(client, expected = { evaluationId: 4, courseId: 6 }) {
  // The seed validates all 10 questions and all 30 approved, current feedbacks.
  // Its idempotent pass leaves the already-created draft unchanged.
  const { evaluationId, courseId } = await seed(client);
  if (Number(evaluationId) !== expected.evaluationId || Number(courseId) !== expected.courseId) throw new Error('Caribú: la evaluación preparada no coincide con la esperada');
  const current = (await client.query('select id,estado,modalidad from public.evaluaciones where id=$1 for update', [evaluationId])).rows[0];
  if (current?.estado !== 'Borrador' || current.modalidad !== 'Inmersiva') throw new Error('Caribú: la evaluación ya no está lista para publicar');
  const legacy = (await client.query("select id,estado from public.evaluaciones where curso_id=$1 and titulo='Evaluación de conocimientos Caribú'", [courseId])).rows;
  if (legacy.length !== 1 || legacy[0].estado !== 'Publicada') throw new Error('Caribú: cambió la evaluación anterior; revisar antes de publicar');
  const updated = await client.query("update public.evaluaciones set estado='Publicada',updated_at=now() where id=$1 and estado='Borrador' returning id,estado", [evaluationId]);
  if (updated.rowCount !== 1) throw new Error('Caribú: no se pudo publicar la evaluación');
  console.log(`Caribú: evaluación inmersiva ${evaluationId} publicada; evaluación anterior ${legacy[0].id} conservada.`);
  return { evaluationId, courseId, state: updated.rows[0].estado, legacyId: legacy[0].id };
}

module.exports = { publish };
