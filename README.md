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
cp .env.example .env.local     # DATABASE_URL_UNPOOLED sale del panel de Neon
npm run db:migrar              # esquema + aislamiento + anti-sobreventa
npm run db:rol                 # crea app_runtime e imprime la DATABASE_URL
                               # ↑ pegar esa DATABASE_URL en .env.local
npm run db:verificar           # confirma que quedó todo bien
npm run dev
```

**`db:rol` no es opcional.** El rol que da el panel de Neon (`neondb_owner`) es
miembro de `neon_superuser`, que tiene el atributo `BYPASSRLS`: **ignora todas
las policies, incluso con `FORCE`**. Como las rutas no llevan `where hotel_id`
—filtra RLS y nada más— usar ese rol significa que cada hotel ve los datos de
los demás, sin ningún error visible. Por eso `withTenant()` verifica el rol en
runtime y se niega a ejecutar si puede saltear el aislamiento.

`db:migrar` deja cualquier base en el estado correcto y se puede repetir. Aplica
las migraciones de esquema una sola vez cada una, y vuelve a afirmar siempre las
policies y la restricción anti-sobreventa — son estado declarado, no un cambio
puntual: si mañana se agrega una tabla de dominio, lo que hace falta es que ese
archivo corra de nuevo. Sobre una base creada con `db:push` (que sincroniza el
esquema sin dejar registro) hay que correr una vez
`npx tsx scripts/migrar.mts --marcar-aplicadas`.

`db:verificar` comprueba las cuatro cosas que sostienen el aislamiento y que
pueden romperse sin tocar una línea de código: el rol sin `BYPASSRLS`, RLS
activo y forzado en las 11 tablas de dominio, la policy de cada una, y la
restricción contra sobreventa. Sale con código 1 si algo falla, así que sirve
en un script de despliegue. Correlo también contra producción:

```bash
DATABASE_URL="postgresql://..." npm run db:verificar
```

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

**2. Row Level Security — base de datos.** Las 11 tablas de dominio tienen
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

Cuatro tablas quedan fuera de RLS, a propósito, y todas por la misma razón: se
consultan **antes** de saber quién es el que llama, así que una policy que
filtra por tenant las volvería ilegibles.

| Tabla | Por qué |
|---|---|
| `usuarios` | El login busca por email antes de saber el hotel |
| `hoteles` | Se lee para resolver el tenant y la configuración |
| `claves_api` | Traduce la clave del chatbot a un `hotel_id` |
| `limites_intentos` | El rate limit corre antes de identificar a nadie |
| `tokens_password` | Valida un enlace que llegó por mail, sin sesión |

En esas tablas el `WHERE` por `hotelId` (o por el id del propio hotel de la
sesión) es **obligatorio y explícito** en cada consulta. No hay red de
contención abajo: es el único lugar del sistema donde un `WHERE` olvidado
todavía puede filtrar datos entre hoteles, y por eso son las consultas que más
atención merecen en una revisión.

**El rol importa tanto como las policies.** La app se conecta con `app_runtime`,
que no es dueño de ninguna tabla y no tiene `BYPASSRLS`. Con el rol que Neon da
por defecto, todo lo de arriba es decorativo. Lo crea `npm run db:rol` y lo
verifica `npm run db:verificar`.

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

- Esquema multi-tenant completo — 14 tablas, todas las de dominio con `hotel_id`
- RLS con `FORCE` sobre las 11 tablas de dominio, más el rol `app_runtime`
  sin `BYPASSRLS` (las dos cosas hacen falta; ver más arriba)
- Restricción de exclusión contra la sobreventa, verificada con 6 pedidos
  simultáneos por la misma habitación: entra uno y los otros cinco reciben 409
- Auth: signup de hotel, login, logout, sesión, alta de empleados, rate limiting
- **Los 60 endpoints del backend original**, porteados y revisados uno por uno
  contra la especificación del código viejo
- **Las 15 pantallas del panel**, con las mismas rutas, el mismo menú por rol y
  la misma identidad visual
- Checkout automático y vencimientos de suscripción como Vercel Crons
- Chatbot de WhatsApp con resolución de hotel por clave de API
- **Landing, registro, recuperación de contraseña y configuración del hotel**:
  un alojamiento se da de alta y se configura solo, sin intervención nuestra
- **Cobro por suscripción con Mercado Pago**, con webhook idempotente y modo
  solo lectura tras siete días de gracia — nunca corte de acceso
- **Página pública de reservas** en `/h/<slug>/reservar`
- Auditoría de reservas, reporte de errores y registro de las corridas de cron
- Términos y privacidad redactados contra lo que el código realmente hace
- Typecheck, lint, build y los 25 tests en verde

**Falta**

- **Credenciales de producción**: Mercado Pago y Resend. Sin ellas el sistema
  arranca igual y funciona todo menos cobrar y mandar correos — está diseñado
  así a propósito.
- **Revisión legal** de `/terminos` y `/privacidad`. Son borradores honestos
  con marcadores `[A DEFINIR]` donde hace falta una decisión humana; ninguna
  afirmación es inventada, pero un abogado tiene que cerrarlos.
- Onboarding guiado: hoy un hotel nuevo entra a un panel vacío. Existe
  `POST /api/habitaciones/sembrar` para cargar el inventario de una, pero no
  hay pantalla que lo use.
- Migrar los datos del Hotel Santino, si alguna vez se decide pasarlo acá.
  Antes hay que correr el reporte de reservas huérfanas del sistema viejo: las
  filas que marca son las que van a rebotar contra las claves foráneas.
- Dos decisiones de producto anotadas y sin tomar: separar `forma_pago` en
  medio de pago y estado de seña (hoy hace las dos cosas, y por eso una reserva
  desaparece de la pantalla de señas pendientes cuando se registra el pago), y
  una tabla de pagos que registre lo que realmente entró — hoy los reportes
  imputan el total de la estadía al día del check-in aunque solo se haya
  cobrado la seña.

### Despliegue

Repositorio: `santi-ms/hotel-saas`. Proyecto de Vercel: `hotel-saas` en el
equipo KodoLab, enlazado al repo, así que cada push a `main` despliega solo.

**Los crons son dos y no tres a propósito.** El plan Hobby admite dos por
cuenta y el tercero se ignora en silencio. La purga del rate limit, que antes
tenía el suyo, corre al final del cron de suscripciones: es mantenimiento
diario sin hora crítica y no justifica gastar el cupo. La ruta
`/api/cron/purgar-intentos` sigue existiendo para dispararla a mano.

Los horarios de `vercel.json` son UTC. Suscripciones va a las 12:00 (9 de la
mañana en Argentina) para mover los estados y avisar por correo antes de que
arranque el movimiento del día; checkout va a las 14:00, cuando ya pasó la
hora de salida.

**`regions: ["gru1"]` no se aplica en Hobby.** Está declarado porque la base
vive en São Paulo y ejecutar ahí ahorra unos 115 ms por viaje —y una
transacción de `withTenant` son cuatro—, pero elegir región es una función de
plan Pro: en Hobby las funciones caen en Virginia y Vercel ignora la línea sin
avisar. Queda escrito para que aplique solo el día que se cambie de plan.

**Nada de comentarios en `vercel.json`.** El esquema de Vercel rechaza
propiedades que no conoce, incluida la convención `"//"`, y el despliegue falla
antes de compilar con `should NOT have additional property`. Lo que haya que
explicar va acá.

Después del primer despliegue con `DATABASE_URL` cargada, correr esto contra
producción: es lo que confirma que el aislamiento entre hoteles quedó activo
del otro lado, y sale con código 1 si no.

```bash
DATABASE_URL="la-de-produccion" npm run db:verificar
```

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
