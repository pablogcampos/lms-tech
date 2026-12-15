// Keep certificate progress aligned with the activities the student player can show.
const visibleCourseActivities = (modules, lessons, activities) => {
  const moduleIds = new Set(modules.map((module) => Number(module.id)));
  const lessonIds = new Set(lessons.map((lesson) => Number(lesson.id)));
  const seen = new Set();

  return activities.filter((activity) => {
    const inModule = moduleIds.has(Number(activity.modulo_id));
    const afterLesson = lessonIds.has(Number(activity.leccion_id));
    const visible = activity.ubicacion === 'FinCurso'
      || (activity.orden != null && inModule)
      || (activity.orden == null && activity.ubicacion === 'DespuesPaso' && afterLesson)
      || (activity.orden == null && activity.ubicacion === 'FinModulo' && inModule);
    const key = `${activity.tipo_actividad}:${activity.id}`;
    if (!visible || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

module.exports = { visibleCourseActivities };
