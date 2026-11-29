# Tutor IA Lite

Implementación acotada al reproductor y editor de lecciones.

- `tutor_lite` opcional: explicación, ejemplo, FAQ y resumen autorizado. Las tres opciones no usan API.
- Endpoint autenticado `POST /api/tutor-lite/:course/:lesson`: valida estudiante activo, matrícula, publicación y bloqueos antes de buscar respuestas.
- FAQ exacta normalizada o misma combinación conservadora de términos; no usa embeddings ni llamadas de clasificación.
- Solo envía la pregunta (500 caracteres) y resumen aprobado (3000 caracteres), nunca HTML, historial, datos de otros cursos o respuestas de evaluaciones.
- Respuestas de hasta 100 palabras. Sin contexto o evidencia suficiente deriva al formador.
- Caché durante 30 días por participante/curso/lección/hash de versión/pregunta. No comparte consultas personales entre estudiantes. Editar contenido invalida por versión.
- Tres llamadas nuevas diarias por estudiante, calendario America/Lima. Reserva persistente antes del envío; errores/timeouts cuentan para evitar consumo ilimitado. FAQ y caché no descuentan.
- Almacén JSON con escritura atómica y archivo de exclusión entre procesos; nunca llama al proveedor sin reservar el cupo. No reintenta automáticamente. Si el proceso termina abruptamente y queda `.lock`, el operador debe comprobar que no hay procesos atendiendo y retirar ese archivo antes de reiniciar.
- Usa el disco persistente local existente. Configurar `TUTOR_STORE_FILE` para un volumen durable. No habilita generación en modo Supabase hasta migrar cupos/caché a almacenamiento transaccional compartido. `migrations/20261123_tutor_lite.sql` añade solamente el campo opcional para ese modo.
- Gemini solo backend: configurar `GEMINI_API_KEY` y `GEMINI_MODEL` compatibles con generateContent y JSON. No reutiliza ni copia secretos de Talent-On; no cambia Groq existente.
- No hay llamadas al abrir tutor ni cargar página. No cambia progreso, monedas ni evaluaciones.

Validación: `node scripts/test-tutor-lite.cjs`, `npm run test:learning`, `npm run build`.
Las pruebas del proveedor utilizan respuestas simuladas; falta prueba real con Gemini cuando se configure la clave/modelo y revisión visual.
