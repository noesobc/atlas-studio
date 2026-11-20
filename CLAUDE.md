# Atlas Studio

## Backend (decidido, pendiente de implementar)

- **Stack:** NestJS + Prisma + SQL Server, con Swagger (OpenAPI) para documentar y probar la API. Todo en TypeScript; reutilizar las reglas y pruebas de `src/app/domain/` en el servidor.
- Los repositorios de `src/app/data/repositories.ts` se implementarán por HTTP contra esa API.
- **Almacenamiento por cuenta:**
  - Cuenta demo: sigue usando IndexedDB y el seed, solo en el build de desarrollo, como ahora.
  - Resto de cuentas: todo se lee y se guarda en SQL Server vía la API; nada en IndexedDB.
  - La implementación de los repositorios se elige al iniciar sesión según la cuenta, no fija en `app.config.ts`.
- En producción no existe la cuenta demo, así que solo se usa la API.
