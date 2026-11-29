# Atlas Studio

- Workspace npm: `npm install` una sola vez en la raíz; los scripts de cada app se ejecutan dentro de su carpeta.
- `frontend/`: app Angular (`npm start`, `npm test`).
- `backend/`: API NestJS (`npm run start:dev`). Fase 1 hecha: estructura, Prisma, Swagger en /api/docs y GET /api/health. Fase 2 hecha: esquema y migración inicial (`backend/prisma/`, diagrama en `docs/diagrams/er.md`); cascada solo en composición, el resto FK NO ACTION. Aún sin endpoints de negocio.
- `packages/domain/` (`@atlas/domain`): entidades y reglas compartidas. El frontend compila `src/` (alias en `frontend/tsconfig.json`); el backend usa `dist/` (CommonJS). Los textos y el idioma entran por `configureDomainI18n` (el frontend lo conecta a Transloco en `core/i18n/locale.ts`).

## Backend (decidido; fases 1 y 2 implementadas)

- **Stack:** NestJS + Prisma + SQL Server, con Swagger (OpenAPI) para documentar y probar la API. Todo en TypeScript; reutilizar las reglas y pruebas de `packages/domain/` en el servidor.
- Los repositorios de `frontend/src/app/data/repositories.ts` se implementarán por HTTP contra esa API.
- **Almacenamiento por cuenta:**
  - Cuenta demo: sigue usando IndexedDB y el seed, solo en el build de desarrollo, como ahora.
  - Resto de cuentas: todo se lee y se guarda en SQL Server vía la API; nada en IndexedDB.
  - La implementación de los repositorios se elige al iniciar sesión según la cuenta, no fija en `frontend/src/app/app.config.ts`.
- En producción no existe la cuenta demo, así que solo se usa la API.

### Paso 1: elegir los repositorios por cuenta (frontend)

Hoy los repositorios se registran una sola vez en `provideIndexedDbRepositories()` y se guardan al crearse (`TripSync`, `AccountDangerDialog`, `LocalAuthService`), y `AuthService` está fijado a `LocalAuthService`. Antes de escribir el backend:

1. **Selector de repositorios:** un servicio guarda el juego activo (local o API) y lo cambia al iniciar o cerrar sesión. `TripSync` y el diálogo le piden el repositorio en cada llamada en vez de guardarlo al crearse. Las interfaces de `frontend/src/app/data/repositories.ts` no cambian.
2. **Escrituras pendientes ligadas a su cuenta:** cada escritura de la cola de `TripSync` recuerda a qué almacenamiento iba, para que las fallidas no acaben en la cuenta siguiente tras cerrar sesión.
3. **`AuthService` que reparte:** en desarrollo, `demo@atlas.studio` va a `LocalAuthService`; todo lo demás, a una implementación HTTP. La sesión guardada incluye de qué tipo es, para restaurarla con la implementación correcta.
4. **IndexedDB solo en desarrollo:** el almacenamiento local se registra desde `frontend/src/environments/environment.development.ts`, como la demo, para que producción solo use la API y no lleve código de IndexedDB. `frontend/scripts/check-bundle-demo.mjs` lo comprueba con una marca más.
5. **Borrado de cuenta en el servidor:** con la API, eliminar la cuenta borra sus viajes y preferencias en el servidor; el diálogo solo los borra en el navegador para la cuenta local.

Las pruebas siguen registrando el almacenamiento local, como ahora.
