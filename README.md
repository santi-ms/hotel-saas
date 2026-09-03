# Hotel SaaS

Versión multi-tenant del sistema de gestión hotelera, para vender como servicio
a varios alojamientos.

Fork conceptual de **HotelGestion2** (Hotel Santino). Aquel sistema sigue
funcionando tal cual en Railway y **no se toca**: este es un proyecto separado,
con su propio repo, su propia base y su propio deploy. Los arreglos no se
propagan solos en ninguna dirección.

| Capa | Original (Hotel Santino) | Este proyecto |
|---|---|---|
| Backend | FastAPI, `hotel.py` (4.463 líneas) | Next.js API routes + TypeScript |
| Base | PostgreSQL en Railway | PostgreSQL en Neon |
| ORM | SQLModel | Drizzle |
| Deploy | Railway + Vercel | Solo Vercel |
| Tenancy | Ninguna (un hotel) | `hotel_id` + RLS |
| Sesión | JWT en localStorage | JWT en cookie httpOnly |

---

## Puesta en marcha

```bash
npm install
cp .env.example .env.local     # completar con datos de Neon
npm run db:push                # crea las tablas
npm run db:rls                 # aplica Row Level Security  <- no saltear
npm run dev
```

`db:rls` es obligatorio. Sin ese paso las tablas quedan sin aislamiento a nivel
de base y el único filtro entre hoteles es el código de la aplicación.

### Las dos connection strings de Neon

`.env.example` pide dos, y no es redundancia:

- **`DATABASE_URL`** — endpoint *pooled* (el host tiene `-pooler`). Lo usa la
  app. En serverless cada invocación abre su conexión; contra el endpoint
  directo se agota el límite apenas hay tráfico.
- **`DATABASE_URL_UNPOOLED`** — endpoint directo. Lo usan las migraciones. El
  pooler corre en modo transaction y hace fallar el DDL de forma intermitente.

---

## Cómo funciona el aislamiento entre hoteles

Dos capas independientes. Si una falla, la otra contiene.

**1. `withTenant()` — aplicación.** Abre una transacción y fija
`app.current_hotel_id` con `set_config(..., true)`. El `true` lo hace local a la
transacción, así que el hotel de un request no puede filtrarse al siguiente
cuando el pool reutiliza la conexión física.

**2. Row Level Security — base de datos.** Las 10 tablas de dominio tienen
`ENABLE` + `FORCE ROW LEVEL SECURITY` con una policy que compara `hotel_id`
contra esa variable. `FORCE` es lo que hace que aplique también al dueño de las
tablas, que es el rol con el que se conecta la app — sin `FORCE` sería
decorativo.

Fuera de `withTenant()` la variable es `NULL`, la comparación da `NULL`, y no se
ve ninguna fila. Falla cerrado.

En la práctica esto significa que un endpoint puede escribir:

```ts
export const GET = rutaProtegida(async ({ tx }) => {
  return tx.select().from(habitaciones);   // sin WHERE hotel_id
});
```

y devolver solo las habitaciones de ese hotel. El `WHERE` olvidado —el bug más
caro de un SaaS multi-tenant— deja de ser posible.

### La excepción

`hoteles` y `usuarios` quedan fuera de RLS, a propósito. El login tiene que
buscar un usuario por email **antes** de saber a qué hotel pertenece: es la
única consulta legítimamente cross-tenant del sistema, y con `FORCE` activo
devolvería cero filas. Esas dos tablas están protegidas por código, en las
rutas de `src/app/api/auth/` y `src/app/api/usuarios/`, donde el filtro por
`hotelId` es explícito y obligatorio.

El camino para cerrar también eso está escrito en `drizzle/0001_rls.sql`
(crear un rol `app_runtime` que no sea dueño de las tablas). Vale la pena
cuando haya clientes pagando, no antes.

---

## Qué se arregló respecto del original

**Registro abierto.** `POST /registro` aceptaba `rol` en el body: cualquiera
podía mandar `{"rol": "dueño"}` y quedar con acceso total. Ahora el signup crea
hotel + dueño juntos con el rol impuesto, y los empleados salen de
`POST /api/usuarios`, que exige sesión de dueño y los ata al hotel de esa sesión.

**Secreto por defecto.** Si faltaba `SECRET_KEY`, el original firmaba con
`"clave-secreta-desarrollo-local-cambiar-en-produccion"`. Un deploy mal
configurado quedaba con clave pública y cualquiera podía firmarse un token de
dueño. Ahora la app se niega a firmar sin `AUTH_SECRET` de 32+ caracteres.

**Token en localStorage.** Accesible desde JavaScript, o sea desde cualquier
XSS. Ahora va en cookie `httpOnly`.

**Enumeración de usuarios en el login.** Un email inexistente respondía en ~1ms
y uno real en ~200ms; la diferencia permitía descubrir qué cuentas existen.
Ahora siempre se corre el bcrypt.

**N+1 en el precio dinámico.** `calcular_precio_dinamico()` se llamaba dentro
del loop de habitaciones y cada llamada volvía a traer todas las habitaciones y
todas las reservas: 40 consultas para responder una búsqueda con 20
habitaciones. Ahora la ocupación se calcula una vez. Mismo resultado, dos
consultas.

**Sin validación de entrada.** El original confiaba en el body. Ahora todo pasa
por Zod, y los rangos de fechas invertidos se rechazan en vez de producir
reservas de duración negativa.

**Items de pedido como JSON en un `text`.** No se podía consultar ni agregar por
producto. Ahora hay tabla `items_pedido`.

**Zona horaria hardcodeada.** `America/Argentina/Buenos_Aires` fijo en el
código. Ahora es por hotel, que es lo mínimo para vender fuera del país.

---

## Estado

**Hecho**

- Esquema multi-tenant completo — 12 tablas, todas con `hotel_id`
- RLS con `FORCE` sobre las 10 tablas de dominio
- Auth: signup de hotel, login, logout, sesión, alta de empleados
- Lógica porteada: precio dinámico y búsqueda de disponibilidad
- `rutaProtegida()`, el envoltorio que hace difícil olvidarse del tenant
- Typecheck y build de producción en verde

**Falta**

- Portar los ~64 endpoints restantes: reservas, pedidos, gastos, stock,
  actividades, clientes, analytics, checkout automático, bot de WhatsApp
- Portar el frontend (~16.000 líneas de React, de Vite a Next)
- `checkout-automatico` pasa a **Vercel Cron** — en serverless no hay proceso
  vivo que lo dispare solo
- Rate limiting en login y signup (hoy no hay nada que frene fuerza bruta)
- Facturación y límites por plan (`hoteles.plan` existe pero no se aplica)
- Onboarding: que un hotel nuevo pueda cargar habitaciones y stock de entrada
- Tests, sobre todo del aislamiento entre tenants

### El patrón para portar endpoints

`src/app/api/habitaciones/route.ts` es la plantilla. En resumen:

```ts
export const GET = rutaProtegida(async ({ tx, sesion, req, params }) => {
  return tx.select().from(tabla);        // tx ya viene scopeado
});

export const POST = rutaProtegida(async ({ tx, sesion, req }) => {
  const datos = MiSchema.parse(await req.json());
  return tx.insert(tabla).values({ ...datos, hotelId: sesion.hotelId });
}, { soloDueño: true });
```

Regla única: **nunca importes `db` en una ruta de dominio.** Si necesitás `db`
en algo que no sea auth, algo está mal planteado.
