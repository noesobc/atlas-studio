# Atlas Studio

Planificador visual de viajes: organiza vacaciones, compara itinerarios y gestiona presupuestos. Pensado para viajeros independientes y pequeñas agencias.

Angular 22 (componentes standalone, Signals, Reactive Forms), Angular CDK (drag & drop, diálogos), Leaflet + OpenStreetMap e IndexedDB.

## Puesta en marcha

```bash
npm install
npm start            # http://localhost:4200
npm test             # pruebas unitarias (Vitest)
npm run build        # build de producción
```

La primera vez se cargan viajes de ejemplo (Costa Amalfitana con tres escenarios, Lisboa, Tokio y Copenhague). Se pueden restaurar desde el menú del usuario (⋯ en la barra lateral).

## Módulos

| Ruta | Módulo |
| --- | --- |
| `/` | **Inicio**: próximo viaje, cuenta atrás, tareas y resumen financiero |
| `/trips` | **Mis viajes**: crear (asistente en 2 pasos), editar, filtrar y eliminar |
| `/trips/:id/studio` | **Trip Studio**: ruta y estancias, agenda diaria, mapa y presupuesto. Cada vuelo, alojamiento o actividad puede tener opciones alternativas que se comparan en un panel lateral (opcional) |
| `/trips/:id/scenarios` | **Escenarios** (opcional): versiones completas del viaje comparadas lado a lado |
| `/trips/:id/calendar` | **Calendario**: vistas día / 3 días / semana / mes con drag & drop y detección de conflictos |
| `/trips/:id/budget` | **Presupuestos**: categorías, límites, reservas, pagos pendientes y divisas |

## Arquitectura

```
src/app/
  core/      servicios transversales (toasts, geocodificación)
  domain/    entidades y lógica de negocio pura (presupuesto, escenarios, fechas, moneda)
  data/      IndexedDB, repositorio y datos de ejemplo
  state/     AtlasStore: única fuente de verdad basada en Signals
  map/       componente de mapa Leaflet reutilizable
  shared/    iconos, pipes, diálogos y buscador de lugares
  features/  dashboard, trips, studio, scenarios, alternatives, calendar, budget, planner (diálogos compartidos)
```

- **Trip** es el agregado que se persiste (un documento por viaje en IndexedDB). Cada **Scenario** contiene su propia ruta (`Destination`), estancias (`Stay`), planes (`ItineraryItem`) y comparativas (`AlternativeGroup` / `Alternative`). Los `Day` se derivan de las fechas del viaje y las estancias.
- **Reservation** y **Payment** viven en el viaje y apuntan a un escenario y a un elemento. Por eso duplicar un escenario nunca duplica reservas ni pagos.
- Las reservas solo cambian por una acción explícita. Eliminar un plan, una estancia, un destino o un escenario reservado exige elegir explícitamente «… y registro de reserva». Atlas no se conecta con proveedores: solo borra su registro, nunca anula una reserva real. Una comparación reservada no deja elegir otra opción; «Ajustar horarios» no mueve planes reservados. Una línea reservada cuenta en el presupuesto por su importe confirmado, aunque después cambie el precio estimado del plan.
- Escenarios compara viajes completos; Trip Studio compara opciones de un elemento concreto. Un viaje se puede planificar entero con un solo escenario y sin alternativas: ambas son herramientas opcionales.
- Los componentes solo leen señales del `AtlasStore` y llaman a sus métodos. Cada mutación crea un nuevo `Trip` y se guarda, de modo que cambiar de escenario, elegir una alternativa o mover un plan en el calendario se refleja a la vez en itinerario, mapa, calendario y presupuesto.
- Los importes guardan su moneda (`Money`). Los totales se convierten a la moneda del viaje con tipos de cambio editables desde Presupuestos.
- **Zonas horarias.** Cada hora es la hora local de su lugar. Destinos y planes guardan su zona IANA (`Destination.timeZone`, `ItineraryItem.startZone` / `endZone`), que se deriva de las coordenadas sin conexión con `@photostructure/tz-lookup`. Un transporte guarda también su `origin`. Duraciones, días de llegada y desplazamientos de planes se calculan con Luxon (`domain/timezones.ts`). Los viajes guardados antes de existir las zonas se migran al abrir la app.
- **Plurales.** Los textos con cantidades usan `Intl.PluralRules` mediante el pipe `plural` y la función `plural()`. Los mensajes están en `core/i18n/plural.ts`: para añadir inglés o rumano basta con añadir las formas de cada idioma (`one`, `few`, `other`…).
- Todas las rutas se renderizan en el cliente (`RenderMode.Client`): los datos están en el navegador y Leaflet necesita el DOM.

El diseño reproduce el prototipo de Figma Make (*Atlas Studio Travel Planner*): paleta azul noche `#17324D`, turquesa `#18A999`, arena `#E8D9BD` y marfil `#F7F5F0`, con tipografías DM Sans y Manrope.
