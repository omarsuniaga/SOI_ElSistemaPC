# Propuesta: el portal de maestros diferencia mis clases de las que suplo

> SOI El Sistema Punta Cana · 11-dic-2026 · Diagnóstico de solo lectura. No se ha cambiado código.

## Problema (Omar)
Cuando un maestro es suplente, por ejemplo Dyakenson en 1B y 2B de Omar, las clases del titular le aparecen en el portal mezcladas con las suyas. Puede entrar por error a una clase que no le toca. Si se ponen en el calendario, le llenan los días de puntos que él no controla.

## Cómo funciona hoy (código revisado)
| Pantalla | Archivo | Qué hace con el suplente |
|---|---|---|
| Hoy (tarjetas de clases del día) | `portal-maestros/views/hoyView.js` y `services/maestroDataService.js → getMisClases()` | Trae las clases donde el maestro es titular, suplente o `maestro_id`, **todas juntas y con la misma tarjeta**. No hay distinción visual. |
| Calendario | `portal-maestros/views/calendarioView.js` | Pinta un punto por clase usando la RPC `fn_estado_asistencia_maestro`. Con el cambio de hoy, al suplente **ya no le salen puntos rojos ni grises** de las clases del titular. Sí le salen **puntos verdes** cuando el titular registró. |
| Historial (Mis clases) | `portal-maestros/views/misClasesView.js` | **Ya distingue**: muestra una etiqueta "Suplencia" y el ícono 🔁 en el selector (`resolverPertenenciaClase`). |
| Registro de asistencia | `portal-maestros/views/asistenciaView.js` | Ya comparte la sesión de la clase y audita la entrada del suplente. No avisa visualmente al abrir. |

La pieza clave ya existe: `suplenciaService.resolverPertenenciaClase(clase, maestroId)` devuelve si el maestro es suplente. Solo hay que usarla en Hoy, Calendario y Asistencia.

## Diseño propuesto
1. **Hoy: dos secciones.** Arriba "Mis clases", sin cambios. Abajo "Clases que cubro (suplente)", con tarjetas en otro color suave y la etiqueta "Suplente de [titular]". Esta sección empieza **plegada**.
2. **Aviso "Por cubrir".** Una clase de suplencia sube a un recuadro destacado solo cuando es de hoy, ya pasó su hora de inicio y el titular no la ha abierto. Así el suplente ve cuándo le toca de verdad.
3. **Calendario limpio por defecto.** Solo muestra los puntos de las clases propias. Un interruptor "Ver clases que cubro" muestra las de suplencia en otro color, por ejemplo violeta. Las clases que el suplente registró él mismo sí cuentan siempre.
4. **Confirmación al entrar.** Al abrir una clase de suplencia sale "Esta clase es de [titular]. ¿Vas a registrarla tú?" con las opciones Sí o Cancelar. Dentro de la clase queda una franja fija: "Registrando como suplente de [titular]".

5. **Hoy pasa a ser "Hoy y pendientes"** (pedido por Omar). Además de las clases de hoy, la pantalla lista **todas las clases pendientes de registrar**, ordenadas de la más reciente a la más antigua: hoy, ayer, anteayer, y así. Cada tarjeta muestra la fecha, la clase, el horario y cuántos días tiene de atraso, y se abre directamente con un toque, igual que desde el calendario. El maestro ya no tiene que buscar los pendientes en el calendario.
   - Fuente de datos: la misma RPC del calendario, `fn_estado_asistencia_maestro`, filtrando los estados `pendiente` y `vencida`. Así Hoy, Calendario y el panel Admin cuentan lo mismo.
   - Al suplente no le aparecen como pendientes las clases del titular, porque la regla de docencia compartida ya lo evita.
   - Para abrir una clase se usa la ruta existente `#/asistencia?clase=<id>&fecha=<fecha>`, que ya funciona para fechas pasadas.
   - **Sin botón "Ver todos"** (pedido por Omar): una sola lista continua que se recorre con scroll, con hoy arriba y lo más antiguo al final. Si hay muchas, se van cargando más al bajar (carga progresiva), para que no se ponga lenta.

## Cambios técnicos estimados (sin tocar la base de datos)
- `maestroDataService.getMisClases`: añadir `esSuplente` y el nombre del titular a cada clase, reusando `resolverPertenenciaClase`.
- `hoyView.js`: separar en dos secciones, agregar el recuadro "Por cubrir" y la lista de pendientes ordenada por fecha descendente (con `obtenerEstadosAsistenciaMaestro` en los últimos 60 días), más los estilos CSS.
- `calendarioView.js`: filtrar las filas de clases de suplencia salvo que esté activo el interruptor, y darles otro color de punto.
- `asistenciaView.js`: añadir el diálogo de confirmación y la franja de suplencia.
- Pruebas: extender los tests existentes de suplencia (`bitacoraView.suplentes.test.js`, `sesionesTeacherAccess.test.js`).

## Estado
- **Diseño aprobado por Omar el 11-dic-2026**, incluida la lista de pendientes en Hoy.
- **Programado el 11-dic-2026** en la rama `feat/portal-hoy-pendientes-suplencias`. Todavía no tiene commit ni push.
  - Nuevo `services/hoyPendientesService.js` con la lógica pura y 11 pruebas.
  - `hoyView.js`: "Mis clases", "Clases que cubro" (plegada y en azul cielo), el recuadro "Por cubrir" y la lista completa de pendientes con carga al hacer scroll. La auto-navegación solo entra a clases propias.
  - `calendarioView.js`: oculta las suplencias por defecto y añade el interruptor "Ver clases que cubro como suplente", que recuerda la preferencia del maestro.
  - `asistenciaView.js`: pide confirmación al entrar como suplente (una vez por clase y fecha) y muestra una franja fija de suplencia.
  - Las 1215 pruebas del portal y de asistencias pasan, y el build compila.
- Pendiente: que Omar lo pruebe en el navegador (como suplente y como titular). Luego commit, push y despliegue, cuando él lo pida.
- Color de suplencia: **azul cielo (#0ea5e9)**, porque el violeta ya se usa en el calendario para "exonerada".

## Franja "Hay una versión nueva. Toca para actualizar" (11-dic-2026)

**Problema:** una app abierta con versión vieja fallaba al abrir el calendario ("Failed to fetch dynamically imported module") porque el service worker es idéntico en cada deploy y la app nunca se enteraba de que había versión nueva.

**Solución (implementada en la rama, sin desplegar):**
- Cada build incrusta un id (`__APP_BUILD_ID__`) y publica `/version.json` (sin caché, regla en `netlify.toml`).
- La app consulta `/version.json` al abrir, al volver a la app y cada 5 min. Si el id difiere, aparece una franja azul fija arriba: "Hay una versión nueva. Toca para actualizar".
- También aparece si falla la carga de una vista incluso tras el reintento y la recarga única (evento `app:chunk-load-failed`).
- Al tocar: borra cachés, actualiza el service worker y recarga completa.
- Archivos: `src/shared/utils/appVersionWatcher.js` (+ test, 9 pruebas), `vite.config.js`, `netlify.toml`, `dynamicImport.js`, `main-maestros.js`.
- Verificado: pruebas de portal y utils pasan, `vite build` genera `dist/version.json`, eslint sin errores.
- Pendiente: probar en el teléfono después del deploy (la primera vez que se despliegue, las apps ya abiertas aún no tienen el vigilante; basta cerrar y abrir una vez).
