# Administración de Techcenter+ Learning: primera intervención

## Alcance y rutas verificadas

- La navegación del administrador agrupa rutas existentes: `admin-center` y `dashboard`; `cursos`, `learning-management`, `evaluaciones` y `certificados`; `usuarios`; `reportes`; `home-config` y `configuracion`. Categorías y asignaciones se gestionan dentro de cursos; rutas, jornadas, entregables y monedas se gestionan desde `learning-management`. No se añadieron pantallas ficticias.
- El encabezado deja de duplicar la navegación del estudiante. El buscador abre el catálogo de cursos al pulsar Intro; la notificación genérica de estudiante se oculta en administración porque no existe una fuente de notificaciones administrativas. El asistente se abre desde el encabezado y no tapa la tabla.
- El logo corporativo claro usa el archivo original `techcenter-logo-dark.png` sobre el menú azul; el encuadre CSS recorta el margen transparente sin estirarlo. Se retiró su copia de la cabecera del catálogo.

## Catálogo de cursos

- El buscador, filtros por estado y categoría, orden y limpieza comparten la barra de la tabla. Las opciones de categoría proceden de los registros recibidos. El contador indica únicamente los cursos de la lista cargada, sin presentarlo como una estadística global.
- Cada fila conserva el nombre, descripción o campaña, categoría, número de módulos, estado y creación. La portada real se muestra si existe; en caso contrario se usa un icono SVG. «Gestionar» y «Editar datos» son acciones visibles. Duplicar, publicar, desactivar y eliminar siguen llamando a sus funciones existentes dentro de un menú contextual. `deleteCourse` conserva la confirmación previa.
- Los estados vacíos, carga y error permanecen visibles. En tablet y móvil la tabla se presenta como filas compactas sin desbordamiento horizontal.

## Iconos y accesibilidad

- `admin_design.html` reemplaza los glifos heredados de Font Awesome en el DOM administrativo y los diálogos por símbolos SVG de Lucide integrados en el HTML. Observa los componentes que se crean después de la carga. Los botones que contienen solo un icono reciben nombre accesible y tooltip; los botones de cierre reciben la etiqueta «Cerrar».
- El conversor deja intacto `currentPlanIcon`, que el código existente actualiza por `className` y está oculto en las vistas administrativas. Las pantallas públicas y del estudiante conservan sus propias reglas de iconos.

## Verificación y límites

- `npm run build`, `npm run test:ui`, `npm run test:viewer` y `npm run test:learning` pasan. La prueba visual de administración usa Playwright a 390, 768 y 1366 px; comprueba menú, logo, filtros, acciones de curso, símbolos SVG, accesibilidad básica y ausencia de desbordamiento. Las capturas se inspeccionaron localmente.
- La revisión visual usa registros de ejemplo aislados en el navegador. No se accedió a una cuenta administrativa real ni se modificaron datos de producción.
- Esta intervención no rediseña las pantallas individuales de usuarios, evaluaciones, certificados, reportes o configuración. El backend, permisos, endpoints y reglas de negocio permanecen intactos.
- No se despliega automáticamente a producción.
