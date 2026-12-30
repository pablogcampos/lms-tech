# Tutor de evaluación inmersiva

La interfaz reutiliza `frontend-gas/assets/tutor-panda-poses.png`: seis poses estáticas del avatar corporativo. La pose cambia con el tipo de explicación; el estado de reproducción pausa o reanuda un efecto CSS muy leve. No hay parpadeo, movimiento independiente de brazos, sincronización labial ni animación corporal real.

Para incorporar gestos naturales se necesitan clips del **mismo avatar** con fondo transparente (idealmente WebM) para reposo, explicación, comparación, énfasis, acierto, acompañamiento y cierre. Cada clip debe poder pausarse y reanudarse con el audio, incluir una imagen de respaldo y respetar `prefers-reduced-motion`. No se deben generar ni sustituir poses sin revisión de identidad corporativa.
