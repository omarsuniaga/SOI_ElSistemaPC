/**
 * CHANGELOG.js — Historial oficial de versiones del SOI Portal
 *
 * Cada entrada tiene:
 *   version  : string  semver (ej: "1.4.0")
 *   date     : string  ISO date (ej: "2026-06-02")
 *   type     : 'feature' | 'fix' | 'security' | 'refactor' | 'perf'
 *   title    : string  resumen de la versión
 *   changes  : string[]  lista de cambios específicos
 *   author   : string  (opcional)
 *
 * INSTRUCCIONES PARA AGREGAR UNA NUEVA VERSIÓN:
 *   1. Agregar un objeto al inicio del array CHANGELOG (más reciente primero)
 *   2. Incrementar APP_VERSION
 *   3. Hacer commit con mensaje: "chore: bump version to X.Y.Z"
 */

export const APP_VERSION = '1.11.0'
export const APP_BUILD_DATE = '2026-12-12'

/** @type {Array<{version: string, date: string, type: string, title: string, changes: string[], author?: string}>} */
export const CHANGELOG = [
  {
    version: '1.11.0', date: '2026-12-12', type: 'feature', title: 'Retiros y comparación con Finanzas',
    changes: ['Agrega expedientes históricos verificados desde el cruce o de forma manual.', 'Registra motivos de retiro y consulta bajas anteriores.', 'Compara el listado de Finanzas en Excel o PDF con alumnos activos e inactivos sin cambiar sus estados.'],
    author: 'SOI',
  },
  {
    version: '1.10.0', date: '2026-12-12', type: 'feature', title: 'Listado de alumnos inactivos en PDF',
    changes: ['Descarga la lista numerada con nombre completo e instrumento. El PDF respeta los filtros de la vista.'],
    author: 'SOI',
  },
  {
    version: '1.9.0', date: '2026-11-27', type: 'feature', title: 'Búsqueda única y selección de expediente',
    changes: ['Seleccionar por nombre permite abrir documentos y gestionar el expediente desde el mismo resultado.',
      'Búsqueda en inactivos y postulados desde el directorio y comprobación de coincidencias al inscribir.'], author: 'SOI',
  },
  {
    version: '1.8.0', date: '2026-11-27', type: 'feature', title: 'Directorio de alumnos y documentos individuales',
    changes: ['Menús de documentos, gestión y reportes con etiquetas visibles en móvil.',
      'Horario individual y clases activas en la ficha técnica.',
      'Historial académico descargable con registros individuales y síntesis con IA revisable.'], author: 'SOI',
  },
  {
    version: '1.7.0', date: '2026-11-26', type: 'feature', title: 'Constancias de inscripción y de estudios por alumno',
    changes: [
      'Dos enlaces desde el perfil: constancia de inscripción y constancia de estudios.',
      'La inscripción incluye aceptación de la beca, condiciones de permanencia, compromiso de pago y firma del representante.',
      'Revisión y captura de datos faltantes antes de generar PDFs, con fecha real de ingreso y formación musical.',
      'Constancia tradicional de estudios con firma y sello institucional, sin compromisos económicos.',
    ], author: 'SOI',
  },
  {
    version: '1.6.1', date: '2026-11-25', type: 'fix', title: 'Constancia y compromisos de inscripción actualizados',
    changes: [
      'Valor real del programa de RD$5,150.00 mensuales y beca de RD$4,500.00 (87% cubierto).',
      'Modalidades de aporte: RD$650.00 mensuales o RD$3,600.00 adelantados en enero por enero a junio.',
      'Eliminado el cuadro de materiales de la constancia; el formulario aclara los costos adicionales de camiseta y cuaderno.',
    ], author: 'SOI',
  },
  {
    version: '1.6.0', date: '2026-11-14', type: 'feature', title: 'Cumpleañeros, compartir mensual e historial de versiones',
    changes: [
      'Cumpleañeros de alumnos y maestros en ADM, con filtros, conteos y fechas pendientes.',
      'Reserva y gestión de un compartir mensual en el calendario, sin afectar asistencias ni enviar convocatorias.',
      'Cada maestro puede completar su propia fecha de nacimiento desde Perfil; el listado muestra solo día y mes.',
      'Resumen de cumpleaños del mes en Clases de Hoy del portal ADM.',
      'Historial de versiones y novedades accesible en ADM y en el perfil del portal maestros.',
    ], author: 'SOI',
  },
  {
    version: '1.5.3', date: '2026-11-13', type: 'fix', title: 'Contraste del historial en modo oscuro', retrospective: true, pullRequests: [170],
    changes: ['Colores del tema para filtros, textos, botones y fechas del historial de clases.', 'Calendarios y desplegables nativos adaptados al modo oscuro, con pruebas de contraste.'],
  },
  {
    version: '1.5.2', date: '2026-11-13', type: 'feature', title: 'Suplencias e historial individual de clases', retrospective: true, pullRequests: [167,168,169],
    changes: ['Registro compartido de clases y planificación entre titular y suplente, con firma de observaciones.', 'Mejoras responsive en Gestión de Usuarios y portales de ADM.', 'Historial individual con contenido, asistencia, evaluación, tareas y recuperación confirmada por el maestro.'],
  },
  {
    version: '1.5.1',
    date: '2026-10-11',
    type: 'refactor',
    title: 'Cambio de modo claro/oscuro solo desde el perfil',
    changes: [
      'Portal de Maestros: eliminado el botón de cambio de modo claro/oscuro del header',
      'El cambio de modo claro/oscuro se realiza desde Perfil; la preferencia guardada se mantiene',
      'Eliminados los estilos CSS del botón del header en 03-layout.css',
    ],
    author: 'Omar',
  },
  {
    version: '1.5.0',
    date: '2026-06-02',
    type: 'feature',
    title: 'Sistema de aprobación de usuarios y control de acceso',
    changes: [
      'Flujo de registro bloqueante: sign out inmediato post-registro, cuenta queda en estado pendiente',
      'Nueva pantalla de espera con 3 pasos visuales, botón "Verificar estado" en tiempo real',
      'Módulo centralizado accessControl.js con mapa de permisos por ruta',
      'Guard en _renderView() que bloquea acceso a rutas admin para maestros sin permiso',
      'Defensa en profundidad en renderAlumnosView y renderClasesView',
      'Maestros con permiso pueden acceder a vista Alumnos y Clases según autorización',
      'PENDING_APPROVAL_SENTINEL en detectarRolMaestro para navegación directa a pantalla de espera',
      'isPendingApproval() expuesto en usePortalAuth para orquestación en initPortal',
    ],
    author: 'Omar',
  },
  {
    version: '1.4.0',
    date: '2026-06-02',
    type: 'feature',
    title: 'Sesión persistente PWA y auto-detección de clase en curso',
    changes: [
      'Sesión persistente por defecto (30 días) para todos los usuarios',
      'Detección de modo PWA standalone: evita solicitar login al reabrir la app',
      'Supabase client con persistSession:true y autoRefreshToken:true explícitos',
      'Renovación automática de pm-session-expires en cada apertura de PWA',
      'Vista Hoy: detección de clase en curso con badge animado "● En curso"',
      'Auto-scroll a la clase activa al cargar la vista',
      'Auto-navegación a la clase en curso con countdown de 3 segundos cancelable',
      'Badge "Próximamente" para clases en los próximos 15 minutos',
      'Clases pasadas con opacidad reducida para mejor jerarquía visual',
      'Login siempre redirige a Hoy después de autenticación exitosa',
    ],
    author: 'Omar',
  },
  {
    version: '1.3.0',
    date: '2026-06-02',
    type: 'refactor',
    title: 'Refactorización arquitectural: shell modular y módulo de horarios',
    changes: [
      'main-maestros.js refactorizado de 1508 líneas a ~280 (orquestador delgado)',
      'Extraído portalShell.js: render de header, sidebar, footer nav y search',
      'Extraído portalRoutes.js: registro de rutas SPA y contenedores de vista',
      'Extraído portalEvents.js: listeners globales (Realtime, shortcuts, resize)',
      'timeUtils.js: timeToMinutes, addMinutes, minutesBetween, roundToHour centralizados',
      'Eliminado undo/redo JSON.parse/stringify duplicado → cloneAssignments()',
      'showToast local en horarioBuilderView reemplazado por AppToast global',
      'ScheduleBlock.js: 100% inline styles migrados a horario-builder.css',
      'ScheduleGrid.js: inline styles eliminados, clases CSS en lugar de style=""',
      'ErrorBoundary duplicado consolidado: portal-maestros re-exporta desde src/components',
      'README.md con arquitectura, decisiones técnicas y comandos de desarrollo',
    ],
    author: 'Omar',
  },
  {
    version: '1.2.0',
    date: '2026-05-15',
    type: 'feature',
    title: 'Constructor de Horarios y módulo de planificación',
    changes: [
      'Editor visual drag & drop para horarios académicos',
      'Motor de detección de conflictos: maestro y salón',
      'Undo/Redo con stack de snapshots',
      'Vistas: grid (hora×día), por maestro, por salón, por clase',
      'PublishWizard: flujo borrador → en revisión → publicado → archivado',
      'Sistema de feedback entre administradores en cada run',
      'Módulo de rutas académicas gamificadas',
      'Constructor de planes semanales por alumno',
    ],
    author: 'Omar',
  },
  {
    version: '1.1.0',
    date: '2026-04-10',
    type: 'feature',
    title: 'Portal de Maestros PWA completo',
    changes: [
      'Registro de asistencias con modo offline (IndexedDB + cola de sync)',
      'Vista Hoy con clases del día ordenadas por hora',
      'Vista Calendario mensual con sesiones registradas',
      'Métricas del maestro: progreso por alumno y clase',
      'Sistema de notificaciones Realtime via Supabase',
      'Push notifications para alertas de clase',
      'Modo claro/oscuro con persistencia',
      'Instalación PWA con banner inteligente',
    ],
    author: 'Omar',
  },
  {
    version: '1.0.0',
    date: '2026-03-01',
    type: 'feature',
    title: 'Lanzamiento inicial — SOI Portal',
    changes: [
      'Panel de administración: alumnos, maestros, programas, clases',
      'Sistema de autenticación con Supabase Auth',
      'Gestión de alumnos con ficha completa y estados',
      'Módulo de inscripciones y postulaciones',
      'Aprobación de maestros pendientes',
      'Dashboard de métricas institucionales',
      'Generación de reportes en PDF (jsPDF)',
      'Arquitectura PWA con Vite + Vanilla JS',
    ],
    author: 'Omar',
  },
]

/**
 * Devuelve la versión más reciente del changelog.
 * @returns {object}
 */
export function getLatestVersion() {
  return CHANGELOG[0]
}

/**
 * Devuelve el color de badge para un tipo de versión.
 * @param {'feature'|'fix'|'security'|'refactor'|'perf'} type
 * @returns {{ bg: string, color: string, label: string }}
 */
export function getVersionTypeMeta(type) {
  const map = {
    feature:  { bg: 'rgba(59,130,246,0.12)',  color: '#3b82f6', label: 'Nueva función' },
    fix:      { bg: 'rgba(239,68,68,0.12)',   color: '#ef4444', label: 'Corrección'    },
    security: { bg: 'rgba(239,68,68,0.18)',   color: '#dc2626', label: 'Seguridad'     },
    refactor: { bg: 'rgba(139,92,246,0.12)',  color: '#8b5cf6', label: 'Refactorización'},
    perf:     { bg: 'rgba(16,185,129,0.12)',  color: '#10b981', label: 'Rendimiento'   },
  }
  return map[type] ?? map.feature
}
