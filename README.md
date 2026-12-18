# Noctel

Sistema de gestión para hoteles, hosterías y cabañas chicas, vendido como
servicio (SaaS) por suscripción mensual. Reemplaza el cuaderno o el Excel del
mostrador: reservas, señas, restobar, stock, gastos, precios por temporada,
analítica y una página pública para que el huésped reserve solo.

Nació como el sistema interno de un hotel real (Hotel Santino) y se reescribió
como plataforma **multi-tenant**: muchos alojamientos en la misma base, cada uno
viendo solo sus datos.

## Qué hace

- **Reservas y calendario del día**: check-in, check-out, señas pendientes e
  historial de cada reserva.
- **Página pública de reservas** por hotel (`/h/<slug>/reservar`), con
  disponibilidad en el momento.
- **Restobar y stock**: pedidos por habitación, ticket térmico, movimientos de
  stock.
- **Gastos, analítica y reportes**: ingresos por día, formas de pago, reporte
  mensual.
- **Usuarios por rol** (dueño y empleado) dentro de cada hotel.
- **Alta y configuración autoservicio**: un hotel se registra, configura y
  empieza a usarlo sin intervención.
- **Cobro por suscripción con Mercado Pago**, con webhook idempotente y período
  de gracia en solo lectura (nunca se corta el acceso de golpe).
- **Tareas programadas**: checkout automático y vencimiento de suscripciones.

## Stack

| Área | Tecnología |
|---|---|
| Frontend y API | Next.js 16 (App Router, route handlers), React 19, TypeScript |
| Estilos | Tailwind CSS 4 |
| Base de datos | PostgreSQL en Neon, Drizzle ORM |
| Autenticación | JWT en cookie `httpOnly` (jose), bcrypt, rate limiting |
| Validación | Zod |
| Pagos y correo | Mercado Pago, Resend |
| Gráficos | Recharts |
| Tests y CI | Vitest, GitHub Actions |
| Deploy | Vercel (con Vercel Cron) |

## Decisiones técnicas destacadas

- **Aislamiento entre hoteles en dos capas.** Cada request corre dentro de
  `withTenant()`, que fija el hotel en una variable local a la transacción, y
  PostgreSQL aplica **Row Level Security con `FORCE`** sobre las 10 tablas de
  dominio. Un `WHERE hotel_id` olvidado no puede filtrar datos de otro hotel:
  la base no devuelve esas filas.
- **Rol de base sin `BYPASSRLS`.** La app se conecta con un rol propio
  (`app_runtime`), y `withTenant()` se niega a ejecutar si el rol puede
  saltear las policies.
  `npm run db:verificar` lo comprueba en cualquier entorno.
- **Sin sobreventa.** Una restricción de exclusión en PostgreSQL impide dos
  reservas superpuestas de la misma habitación, incluso con pedidos
  simultáneos.
- **Seguridad respecto del sistema original**: registro sin elección de rol
  desde el cliente, secreto de firma obligatorio, sesión fuera de
  `localStorage`, login sin enumeración de usuarios por tiempo de respuesta y
  validación de toda entrada con Zod.

El detalle de cada decisión está en
[docs/ARQUITECTURA.md](docs/ARQUITECTURA.md), y el plan de respaldos en
[docs/RESPALDOS.md](docs/RESPALDOS.md).

## Estructura

```
src/
  app/
    (panel)/        pantallas internas del hotel (dueño y empleados)
    api/            66 endpoints REST, todos con aislamiento por hotel
    h/[slug]/       página pública de reservas de cada hotel
    registro, login, recuperar, terminos, privacidad
  components/       componentes compartidos del panel y la landing
  db/               esquema de Drizzle y conexión con withTenant()
  lib/              auth, precios, disponibilidad, suscripción, correo
drizzle/            migraciones SQL, más las policies de RLS
scripts/            migrar, crear el rol de la app, verificar, respaldar
tests/              tests de Vitest (aislamiento, precios, suscripción)
```

## Cómo correrlo

Requisitos: Node.js 22 y una base PostgreSQL (el proyecto usa Neon).

```bash
npm install
cp .env.example .env.local   # completar DATABASE_URL_UNPOOLED y AUTH_SECRET
npm run db:migrar            # esquema, aislamiento y anti-sobreventa
npm run db:rol               # crea el rol app_runtime e imprime su DATABASE_URL
                             # (pegarla en .env.local)
npm run db:verificar         # confirma que el aislamiento quedó activo
npm run dev                  # http://localhost:3000
```

`.env.example` lista todas las variables con una explicación de cada una.
Mercado Pago y Resend son opcionales: sin esas claves la app funciona todo
menos cobrar y mandar correos.

## Scripts

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` / `npm start` | Build y servidor de producción |
| `npm run lint` | ESLint |
| `npm run typecheck` | Chequeo de tipos de TypeScript |
| `npm test` | Tests con Vitest |
| `npm run db:migrar` | Aplica migraciones, policies de RLS y la restricción anti-sobreventa |
| `npm run db:rol` | Crea el rol de base que usa la app |
| `npm run db:verificar` | Verifica rol, RLS y restricciones; sale con código 1 si algo falla |
| `npm run db:respaldar` / `db:restaurar` | Respaldo de la base a un archivo SQL y restauración |

## Tests

```bash
npm test
```

Los tests de aislamiento corren contra un PostgreSQL real, porque Row Level
Security no se puede simular. Necesitan `DATABASE_URL_TEST`; sin esa variable
se saltean y el resto corre igual. El CI de GitHub Actions corre tipos, lint,
build y tests en cada push y pull request.

## Estado

En funcionamiento: los 60 endpoints del sistema original porteados a
multi-tenant, el panel completo, la página pública de reservas y el cobro por
suscripción. Pendiente: credenciales de producción de Mercado Pago y Resend,
revisión legal de términos y privacidad, y un onboarding guiado para hoteles
nuevos.
