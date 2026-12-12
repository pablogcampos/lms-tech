# Corrección del reproductor de aprendizaje

## Causa comprobada

El visor calculaba el ancho de un HTML embebido como `alto disponible × proporción del iframe`. A 1366 × 768, las barras y tarjetas dejaban 232 px de alto; un material de 16:9 terminaba en 412 × 232 px dentro de un área de 1303 px de ancho. Además, reglas antiguas fijaban la columna de texto del temario a 30 px y ampliaban los botones del pie en móvil.

## Corrección acotada

- El material embebido usa todo el ancho de su columna y conserva la proporción declarada por el autor. El cálculo de ajuste por altura se reserva para el modo inmersivo, donde debe caber en el viewport. El HTML independiente recibe un área adaptable de 500 a 700 px en escritorio.
- El reproductor ocupa el ancho del navegador, con temario de 280 px y contenido flexible. El curso y el avance están en el temario; la barra horizontal duplicada queda oculta.
- El aviso permanente de paso guardado pasó a un estado compacto respaldado por el progreso real. Las instrucciones pendientes se sitúan después del contenido.
- Los controles de ampliación, pantalla completa, temario y tutor comparten la línea de información de la actividad. El tutor cerrado no flota sobre el visor. Los botones inferiores conservan su función y tamaño natural.
- Se corrigió la columna de información del temario para que el nombre y los datos secundarios se lean alineados a la izquierda.

## Validación

Playwright verificó 1366 × 768, 1440 × 900, 1920 × 1080 y 390 × 844: ancho del iframe, proporción original, posición del temario, navegación, tutor, modo inmersivo, pantalla completa, Office, imagen, errores y reintentos. También se probaron un iframe directo y HTML independiente. Las pruebas locales de avance y evaluación siguen pasando.

Las capturas usan contenido sintético. En este turno no se adjuntó la captura mencionada dentro del encargo, ni se validó el Genially real con una sesión de estudiante. La rama queda preparada para revisión sin desplegar a producción.
