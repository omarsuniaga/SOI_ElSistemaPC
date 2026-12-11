# Diagnóstico: docencia compartida (titular + suplente) sin deuda duplicada

> SOI El Sistema Punta Cana · 11-dic-2026

## ✅ Estado (11-dic-2026, 13:30)
- **Regla decidida por Omar (versión simple, sin protocolo):** si titular o suplente registra, la clase queda cubierta para ambos. El suplente nunca arrastra deuda. Si nadie registra, la deuda es del titular (o del maestro del horario). Cuando un titular no puede por una temporada larga, se cambia el suplente a titular.
- **Cambio 1 APLICADO en producción:** `fn_estado_asistencia_maestro`. Permisos y control de acceso intactos.
- Validación (últimos 60 días): Naroldy pasa de 26 clases de deuda fantasma a 0; Charli de 4 a 1; Omar, en el Taller 2dos, de 5 a 1; Jaime se mantiene en 12, que son reales.
- Rollback guardado: `docs/planning/rollback_fn_estado_asistencia_maestro_20261211.sql`. Migración: `supabase/migrations/20261211170000_docencia_compartida_estado_asistencia_maestro.sql` (aún sin commit en el repo).
- Pendientes: Cambios 2 y 3; poner a Naroldy como titular de Iniciación de Violas y como suplente de Talleres de Violas; registrar las 12 clases reales de viola.

> Repo revisado: `omarsuniaga/SOI_ElSistemaPC` @ `5022548` · BD: `SOI_DDBB_EL_SISTEMAPC`

## 1. Requisito (Omar)

Una clase puede tener un **titular** y un **suplente** (monitor y monitor suplente) que se cubren entre sí. **Si cualquiera de los dos registra la sesión, la clase queda cubierta para ambos** y nadie arrastra deuda. Debe ser parte de la arquitectura del SOI, no de un reporte aparte.

## 2. Qué ya funciona bien (frontend)

El portal de maestros **ya implementa la mitad del modelo**:

| Pieza | Archivo | Comportamiento |
|---|---|---|
| Resolver titular/suplente | `src/portal-maestros/services/suplenciaService.js` → `resolverPertenenciaClase()` | Fuente única: decide que la sesión pertenece al **titular** aunque la abra el suplente |
| Sesión compartida | `src/portal-maestros/views/asistenciaView.js` (≈L262 y L2756) | Busca la sesión del día **sin filtrar por maestro** y guarda con `maestro_id = titular`. Una sola fila por clase y día |
| Visibilidad | `services/sharedSessionAccess.js` | El suplente ve las sesiones del titular |
| Auditoría | `services/substituteAuditService.js` + `SPEC_suplencias_auditoria.md` | Registra qué hizo el suplente (`SUBSTITUTE_ENTER`, asistencia, contenido) |

## 3. Dónde se rompe (base de datos): la causa de la deuda

`public.fn_estado_asistencia_maestro` (y `fn_resumen_cumplimiento_asistencia`, que la usa) es la **función canónica** que alimenta el dashboard de cumplimiento (`admin-dashboard/api/adminMaestroApi.js`, `asistencias/api/asistenciasSupabase.js`, `recordExemptionsAdapter.js`).

Tiene dos fallos que contradicen el modelo del frontend:

**Fallo A: el suplente "debe" todas las clases que suple.**
En `programadas`, la clase se asigna a cualquier maestro que sea `maestro_principal_id` **o `maestro_suplente_id`** o `maestro_id` o `clase_horarios.maestro_id`. Es decir, la misma clase genera una obligación para el titular **y otra para el suplente**.

**Fallo B: solo cuenta la sesión si la abrió ese mismo maestro.**
En `evaluadas`, la sesión se busca con `sc.maestro_id = p.maestro_id`. Como el portal guarda la sesión a nombre del titular, al suplente **nunca** le aparece cubierta, y queda `pendiente`/`vencida` aunque la clase se haya dado.

Efecto combinado:
- Titular registra → el suplente queda con deuda.
- Suplente registra (ya a nombre del titular) → el titular queda cubierto, pero el suplente sigue con deuda.
- Sesiones antiguas guardadas a nombre del suplente → el titular queda con deuda. En el semestre hay **13 de 50 sesiones** de clases con suplente guardadas así, anteriores al fix del frontend.

Otros puntos que también filtran por maestro y deben revisarse con el mismo criterio:
- `registro_exoneraciones` se evalúa por `x.maestro_id = e.maestro_id`: una exoneración del titular no cubre al suplente.
- `queueSyncHandler.js` → `updateExistingSesion()` actualiza por `(clase_id, fecha, maestro_id)`. Funciona si el payload trae `maestro_id = titular` (hoy sí), pero es frágil.
- Constraint `UNIQUE (clase_id, fecha, maestro_id)` en `sesiones_clase`: permite **dos** sesiones el mismo día si cada maestro crea la suya por otra vía (por ejemplo, SQL o un flujo viejo).

## 4. Hallazgo sobre el caso Jaime / Naroldy

| Clase | Titular | Suplente | Sesiones últimos 30 días |
|---|---|---|---|
| Iniciación de Violas | Jaime De La Cruz | Maria Naroldy Hilario | **0** (última: 4-nov) |
| Talleres de Violas | Jaime De La Cruz | — (sin suplente) | **0** (última: 7-nov) |
| Clases de Violas | Omar Suniaga | Maria Naroldy Hilario | 5 |

Las 13 clases pendientes de Jaime **no son un error de atribución**: nadie las ha registrado en el SOI desde inicios de noviembre. El arreglo de arquitectura evita deudas duplicadas a futuro, pero esas 13 clases necesitan que Naroldy (o Jaime) las registre. Además, Talleres de Violas no tiene suplente asignado.

## 5. Propuesta de diseño

### Principio
**La obligación es de la clase, no de la persona.** Una sesión registrada por cualquier miembro del equipo docente cierra la obligación de todo el equipo.

### Cambio 1 (núcleo, BD): `fn_estado_asistencia_maestro`
- Buscar la sesión por `(clase_id, fecha)` **sin filtrar por `maestro_id`**, igual que hace el frontend.
- Si el maestro consultado es **suplente** y la clase está cubierta por cualquiera, el estado es `registrada` (o un nuevo `cubierta_por_equipo` si se quiere distinguir).
- Si **nadie** registró, la deuda se atribuye **solo al titular** y el suplente la ve como `por_cubrir` sin afectar su solvencia, salvo que exista una ausencia aprobada del titular (ver Decisión 1).
- Aplicar el mismo criterio a `registro_exoneraciones`: que cubra a nivel de clase y fecha.

### Cambio 2 (datos): normalizar sesiones históricas
Migración que reasigne a `maestro_id = titular` las 13 sesiones guardadas a nombre del suplente. Se conserva el actor real en la bitácora de suplencias o en `observaciones_sesion.maestro_id`.

### Cambio 3 (integridad): una sesión por clase y día
Reemplazar `UNIQUE (clase_id, fecha, maestro_id)` por `UNIQUE (clase_id, fecha)` para sesiones regulares (las emergentes e institucionales siguen sus reglas). Antes hay que verificar que no existan duplicados.

### Cambio 4 (futuro, opcional): equipo docente N:M
Si una clase llega a tener más de dos docentes (monitor, monitor suplente, auxiliar…), sustituir las columnas `maestro_principal_id`, `maestro_suplente_id` y `maestro_auxiliar_id` por una tabla `clase_docentes (clase_id, maestro_id, rol, vigente_desde, vigente_hasta)`. Con dos roles, las columnas actuales bastan: **no se recomienda hacerlo ahora**.

### Documentación
- `CONTEXT.md`: agregar los términos **Equipo docente**, **Titular** y **Suplente**, y la regla "la obligación es de la clase".
- `SPEC_suplencias_auditoria.md`: añadir una sección "Cumplimiento compartido".

## 6. Decisiones pendientes (Omar)

1. ~~Si nadie registra la clase, ¿quién carga la deuda?~~ **Decidido:** el titular. Sin trámite de ausencias.
2. **¿Distinguir en reportes "registrada por el suplente"?** Recomendado: sí, como dato informativo (bitácora), sin afectar el cumplimiento.
3. **Talleres de Violas:** ¿asignar a Naroldy como suplente?

## 7. Orden de implementación sugerido

1. Cambio 1, con pruebas: titular registra, suplente registra, nadie registra, exoneración.
2. Cambio 2 (migración de datos, con vista previa).
3. Cambio 3 (constraint), tras verificar que no hay duplicados.
4. Documentación (`CONTEXT.md` y SPEC).

Riesgo bajo: el frontend ya opera con el modelo correcto, y el cambio se concentra en la función SQL canónica que usan los dashboards.

## Cambios de configuración (11-dic-2026)
- **Violoncello (Aarón dejó la cátedra, Alondra la asume):** los horarios de Taller de Violoncello, Grupo A y Grupo B pasaron de Aarón a Alondra. Los Grupos A y B fueron reactivados porque estaban inactivos desde el 29-oct y se siguen dando. Alondra tiene 12 clases sin registrar: Taller con 7 martes (27-oct a 8-dic), Grupo B con 4 y Grupo A con 1. Las vigencias no se tocaron porque requieren admin.
- **Iniciación Coral A/B e Iniciación Musical Mixto (Raquel titular):** APLICADO: Daniela es suplente en las 3 clases y los 2 horarios que estaban a nombre de Daniela volvieron a Raquel.
- **Violas (configuración final confirmada por Omar):** Iniciación de Violas: Naroldy titular, Jaime suplente y horario a nombre de Naroldy. Talleres de Violas (sábados 9:00): Jaime titular, Naroldy suplente y horario a nombre de Jaime; tiene 5 sábados sin registrar, del 7-nov al 5-dic. Clases de Violas (jueves 15:30–18:30): Omar titular y Naroldy suplente, sin cambios.
- **Kalani Paredes (de viaje en China hasta febrero):** Williams Fariñas quedó como suplente de sus 5 clases: Taller de Contrabajos, Cátedra de Contrabajo, Clases de Lutheria, Ensayo General y Seccional de Violoncello y Contrabajo. Kalani sigue siendo la titular, por decisión de Omar, y los horarios siguen a su nombre. Si William no registra, la deuda le aparece a Kalani.
- **Omar (violines):** Dyakenson Lamerique quedó como suplente de las dos clases de Omar de los miércoles y viernes: 1B - Clases de Violines (17:00) y 2B - Clases de Violines (15:30). 3A (martes) no tiene suplente. Si Dyakenson junta sus alumnos con los de Omar al cubrir, lo coordinan ellos; el SOI solo registra la sesión.
