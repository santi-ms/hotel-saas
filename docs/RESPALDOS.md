# Respaldos

Este archivo se lee a las 3 de la mañana con un problema encima. Está ordenado
para eso: primero qué hacer, después por qué.

> **Estado hoy: el respaldo automático está ESCRITO pero todavía NO CORRE.**
> Le faltan los dos secretos de la sección 8 (`DATABASE_URL_UNPOOLED` y
> `RESPALDO_PASSPHRASE`). Hasta que estén cargados y el workflow haya corrido
> una vez, **la sección 4 no tiene ningún archivo del que partir** y lo único
> que hay es la ventana de historial de Neon (sección 3): 6 horas en el plan
> Free. Si estás leyendo esto con un problema encima y nunca se cargaron esos
> secretos, andá directo a la sección 3.
>
> Cuando el workflow ya esté encendido, borrá este recuadro.

---

## 0. Se perdió algo. ¿Qué hago?

**Lo primero: no toques la base todavía.** Ni un DELETE más, ni un UPDATE "para
probar". Cada minuto que la base sigue escribiendo consume la ventana de
historial de Neon, que en el plan gratuito es de **6 horas**. Anotá en algún
lado la hora aproximada del desastre antes de seguir leyendo.

```
¿Cuánto hace que pasó?

├─ Menos de 6 horas
│    → Historial de Neon. Es lo mejor que hay: recupera la base ENTERA,
│      exacta, al segundo anterior. Sección 3.
│
├─ Más de 6 horas (plan Free)  ·  más de 7 días (plan Launch)
│    → El historial de Neon ya no lo tiene. Volcado propio. Sección 4.
│      Se pierde todo lo que entró entre el último volcado y ahora.
│
└─ Se perdió el proyecto de Neon entero / la cuenta / el acceso
     → Volcado propio, y es lo ÚNICO que sirve. Ningún plan de Neon,
       ni el más caro, te protege de perder Neon. Sección 4.

¿Es una fila o dos, y el resto de la base sigue viva y trabajando?
     → NO restaures nada encima. Sección 5: "Recuperar unas filas sin
       pisar el resto".
```

**Regla que no se negocia:** nunca restaures sobre la base de producción que
está viva. Restaurá sobre un branch nuevo de Neon, mirá que esté lo que buscás,
y recién ahí decidí. Un branch de Neon se crea en segundos y no cuesta nada.

---

## 1. Qué se pierde de verdad (inventario honesto)

Antes de decidir cómo recuperar, hay que saber qué es recuperable.

### Borrado físico, sin papelera — no queda nada

| Qué | Endpoint | Quién puede | Qué más se lleva |
|---|---|---|---|
| **Gasto** | `DELETE /api/gastos/{id}` | cualquier empleado | nada más lo referencia. Se va limpio y sin rastro. |
| **Pedido** | `DELETE /api/pedidos/{id}` | cualquier empleado | sus `items_pedido` por `ON DELETE CASCADE`. Y `movimientos_stock.pedido_id` pasa a `NULL` (`set null`): el movimiento sobrevive pero deja de saber a qué pedido pertenecía. |
| **Items de un pedido** | `PUT /api/pedidos/{id}` | cualquier empleado | el PUT **borra todos los items y los reescribe**. Un PUT con la lista equivocada se lleva los originales. No es un DELETE, pero se comporta igual. |
| **Actividad** | `DELETE /api/actividades/{id}` | cualquier empleado | nada. |
| **Cliente** | `DELETE /api/clientes/{id}` | cualquier empleado | nada: la ruta contesta **409** si tiene reservas. |
| **Habitación** | `DELETE /api/habitaciones/{id}` | solo dueño | contesta **409** si tiene reservas, pedidos o chats. Pero `gastos.habitacion_id` pasa a `NULL` (`set null`): el gasto sobrevive y pierde a qué habitación era. |

Los dos primeros son los caros, y por la misma razón: **son plata**. Borrando
gastos se maquilla el balance del día; borrando pedidos se maquilla la caja. Ni
uno ni otro exige rol de dueño, y ninguno de los dos deja registro de quién lo
hizo. Ver el comentario de `src/app/api/gastos/[id]/route.ts`: es una decisión
consciente heredada del sistema original, no un olvido, pero el respaldo es la
única red que hay debajo.

### Baja lógica — se recupera con un UPDATE, sin respaldo

- **Stock** (`stock.eliminado_en`). `DELETE /api/stock/{id}` marca la fecha y
  los listados filtran por `eliminado_en is null`. La fila sigue ahí con todo
  su historial de `movimientos_stock`.

  Revivirlo:
  ```sql
  update public.stock set eliminado_en = null
   where hotel_id = '<uuid del hotel>' and nombre_producto = 'Cerveza';
  ```
  (o directamente `POST /api/stock` con el mismo nombre: la ruta lo revive.)

### Cancelación sin borrar — la fila queda entera

- **Reservas**: `estado = 'cancelada'`. La fila no se toca. Y además hay
  `auditoria_reservas`, que guarda quién, cuándo, desde dónde y los valores
  **anteriores** de lo que cambió. Es la única tabla del sistema con historial
  propio: una reserva "perdida" casi nunca necesita un respaldo, necesita
  `GET /api/reservas/{id}/historial`.
- **Pedidos**: `estado = 'CANCELADO'`. La fila queda (el que no queda es el
  borrado de la tabla de arriba).

### Lo que borra TODO de un hotel

Catorce tablas cuelgan de `hoteles` con `ON DELETE CASCADE`: `claves_api`,
`usuarios` (y de ahí `tokens_password`), `habitaciones`, `clientes`,
`reservas`, `pedidos`, `items_pedido`, `gastos`, `actividades`, `stock`,
`movimientos_stock`, `chat_sessions`, `auditoria_reservas` y `suscripciones`.

Un `delete from hoteles where id = '...'` borra el hotel entero, incluida su
auditoría y su suscripción. **Buena noticia: ninguna ruta de la API borra un
hotel.** Solo se llega ahí con SQL a mano o desde el panel de Neon — o sea, un
error de operación a las 3 de la mañana. Es exactamente el escenario para el
que existe el volcado.

### Lo que se pisa sin borrarse (y tampoco deja rastro)

`PUT /api/gastos/{id}` reemplaza descripción y monto, y `PUT /api/pedidos/{id}`
reemplaza el pedido completo. Ninguno de los dos guarda el valor anterior.
Sobreescribir un monto es tan irreversible como borrarlo, y no hay un DELETE en
el log que lo delate. El respaldo del día anterior es la única forma de saber
qué decía antes.

### Lo que no hay que respaldar

- `limites_intentos`: la purga el cron `purgar-intentos` todos los días. Si se
  pierde, el peor efecto es que alguien tiene un intento de login de más.
- El esquema. Vive en `drizzle/` dentro del repositorio, y se aplica con
  `npm run db:migrar`. Por eso el volcado es **solo datos**.

---

## 2. Qué cubre Neon por sí solo (y qué no)

Neon guarda un historial de cambios (WAL) y sobre eso ofrece **instant
restore**: llevar un branch —o crear uno nuevo— a cualquier instante dentro de
la ventana. No es un archivo que se copia: es una operación de metadatos, tarda
segundos y no depende del tamaño de la base.

Verificado el **2026-09-05** en `neon.com/pricing` y
`neon.com/docs/introduction/plans`:

| | Free | Launch | Scale |
|---|---|---|---|
| Ventana de historial | **6 horas** (hasta 1 GB-mes) | hasta **7 días** | hasta **30 días** |
| Costo del historial | incluido | USD 0,20 / GB-mes | USD 0,20 / GB-mes |
| Almacenamiento | 0,5 GB por proyecto | USD 0,35 / GB-mes | USD 0,35 / GB-mes |
| Cómputo | **100 CU-hora / proyecto / mes** | USD 0,106 / CU-hora | USD 0,106 / CU-hora |
| Branches | 10 por proyecto | 10 por proyecto | 25 por proyecto |
| Precio base mensual | USD 0 | pago por uso, sin mínimo | pago por uso, sin mínimo |

**Lo que Neon cubre bien:** el error reciente. Alguien corrió el DELETE
equivocado hace veinte minutos, o una migración salió mal. Se vuelve al segundo
anterior, con TODA la base, exacta. Ningún volcado propio compite con eso.

**Lo que Neon no cubre, en ningún plan:**

1. **Perder Neon.** Cuenta suspendida, proyecto borrado por error, factura
   impaga, la empresa cambia de dueño. El historial vive adentro del mismo
   proyecto que desapareció.
2. **El error viejo.** Un gasto borrado el lunes que se nota el miércoles queda
   fuera de las 6 horas y fuera de los 7 días si pasó una semana.
3. **La corrupción lenta.** Un bug que ensucia datos de a poco durante un mes.
   Cuando se detecta, todos los puntos del historial ya están sucios. Ahí lo
   que sirve es una serie de volcados viejos, no una ventana continua.
4. **Llevarse los datos a otro lado.** Cambiar de proveedor, o darle a un hotel
   su información si se va. Un instant restore no es un archivo.

**Además, un detalle del plan Free que no es de respaldos pero decide todo:**
son 100 CU-hora por mes, o sea unas 400 horas de un compute de 0,25 CU
(≈13 horas por día). **Cuando se agotan, el compute se suspende hasta el mes
siguiente.** No es lento: es que no hay base. Con dos o tres hoteles usando el
panel, el chatbot de WhatsApp y tres crons diarios, eso se agota antes de fin de
mes. Y el día que pase, hay una recepción que no puede hacer un check-in.

---

## 3. Restaurar desde el historial de Neon, paso a paso

Sirve si el desastre entra en la ventana (6 h en Free, 7 días en Launch).

### 3.1 Averiguar la hora exacta

Necesitás un instante **anterior** al desastre. Fuentes, en orden de confianza:

- `auditoria_reservas.fecha` si lo que se rompió son reservas.
- `corridas_cron.iniciado_en` si sospechás de un cron.
- Sentry (`reportarError`) o los logs de Vercel.
- Preguntarle al hotel a qué hora fue. Restá 10 minutos y usá eso: perder diez
  minutos de datos es mucho mejor que restaurar a un punto que ya estaba roto.

El formato es RFC 3339 en **UTC**: `2026-09-05T02:40:00Z`. Argentina es UTC−3,
así que las 23:40 del día anterior en Buenos Aires son las `02:40Z` de hoy.

### 3.2 Primero mirar, sin tocar producción

Creá un branch a ese instante y revisalo. Esto no modifica nada.

Desde la consola de Neon: **Branches → Create branch → Include data up to →
Specific date and time**.

Con el CLI (`npm i -g neonctl`, `neon auth`):

```bash
neon branches create --name rescate --parent 2026-09-05T02:40:00Z
neon connection-string rescate --role-name neondb_owner    # imprime la URL
```

Conectate a ese branch y comprobá que el dato esté:

```bash
DATABASE_URL_UNPOOLED="<la url del branch rescate>" npm run db:verificar
```

```sql
select count(*) from public.gastos where hotel_id = '<uuid>' and fecha::date = '2026-09-03';
```

Si está lo que buscabas, seguí. Si no está, probá con un instante más temprano
y creá otro branch: son gratis y no se pisan entre sí.

### 3.3 Decidir cómo volver

**Opción A — mover producción al pasado.** Es lo correcto cuando el desastre
fue grande y reciente (una migración que salió mal, un DELETE masivo).
**Descarta todo lo que se escribió después de ese instante**, así que solo se
hace con el hotel avisado.

```bash
neon branches restore main ^self@2026-09-05T02:40:00Z \
  --preserve-under-name main_antes_del_rescate_2026-09-05
```

`--preserve-under-name` es obligatorio con `^self` y es lo que te salva si te
equivocaste de hora: el estado anterior queda guardado en ese branch y podés
volver. **No lo omitas.**

**Opción B — apuntar la app al branch de rescate.** Sirve si querés volver a
operar ya y ordenar después: cambiás `DATABASE_URL` y `DATABASE_URL_UNPOOLED`
en Vercel apuntando al branch nuevo y redeployás. Ojo: el rol `app_runtime` no
existe en el branch nuevo hasta que corras `npm run db:rol` contra él (ver 4.4).

**Opción C — traerte solo las filas que faltan.** Es lo más frecuente y casi
siempre lo correcto. Sección 5.

---

## 4. Restaurar desde un volcado, paso a paso

Sirve siempre, incluso si Neon desapareció. Es más trabajo y se pierde lo que
entró desde el último volcado.

### 4.1 Conseguir el archivo

Está en uno de estos lugares (ver sección 7):

- Artefacto del workflow **Respaldo de la base** en GitHub → pestaña Actions →
  la corrida del día → *Artifacts* → `respaldo-<run_id>`. Viene cifrado.
- La copia mensual en el disco propio / el bucket.

Descifrarlo (la passphrase es el secreto `RESPALDO_PASSPHRASE`, y tiene que
estar en el gestor de contraseñas — **si se perdió, el archivo no se abre y no
hay a quién pedírselo**):

```bash
gpg --decrypt --output respaldo.sql hotel-saas-2026-09-05T06-00-00Z.sql.gpg
```

Abrí las primeras 25 líneas y leelas. El encabezado dice contra qué base se
tomó, con qué rol, cuántas tablas, **el commit del repositorio** y la última
migración. Ese commit es contra el que hay que restaurar.

```bash
head -25 respaldo.sql
```

### 4.2 Poner el repositorio en el commit correcto

El volcado trae **solo datos**. El esquema lo trae el repo:

```bash
git checkout <el commit que dice el encabezado>
npm ci
```

Si el esquema actual es **más nuevo**, suele andar igual: las columnas nuevas
toman su valor por defecto. Si es **más viejo**, falla fuerte y claro en el
primer insert que sobre una columna — que es lo que tiene que pasar.

### 4.3 Una base vacía donde restaurar

**Nunca sobre la base que está viva.** Un branch nuevo de Neon, sin datos.
`--schema-only` copia el esquema del branch padre y **ninguna fila**:

```bash
neon branches create --name restauracion --schema-only
neon connection-string restauracion --role-name neondb_owner
```

Poné esa URL en `.env.local` como `DATABASE_URL_UNPOOLED`.

⚠️ **Acá hay un paso que parece de más y no lo es.** El branch `--schema-only`
ya viene con las tablas y los tipos copiados del padre, pero **con el registro
de migraciones vacío** (es esquema, no datos). El migrador de Drizzle mira ese
registro, lo ve en cero y arranca por `0000_esquema_completo.sql`, que empieza
con `CREATE TYPE "public"."categoria_stock"` — sin `IF NOT EXISTS`, como todas
las migraciones de este repo. Resultado: `db:migrar` muere en la primera línea
con `type "categoria_stock" already exists` y no llega a aplicar ni las
policies ni la restricción anti-sobreventa.

Primero se le dice que ese esquema ya está, y recién después se corre normal:

```bash
npm run db:migrar -- --marcar-aplicadas   # anota las migraciones SIN ejecutarlas
npm run db:migrar                          # ahora sí: RLS + anti-sobreventa
```

`--marcar-aplicadas` **solo va cuando la base ya tiene la forma del esquema**
(un branch `--schema-only`, o una base hecha con `db:push`). En un **proyecto
de Neon nuevo y vacío** no lo corras: ahí el esquema hay que crearlo de verdad
y alcanza con `npm run db:migrar` a secas. Si te equivocás y lo corrés sobre
una base vacía, no se rompe nada pero el paso 4.4 falla enseguida con
`Esta base todavía no tiene el esquema`.

La segunda corrida es la que importa y no es opcional: `db:migrar` **vuelve a
afirmar las policies de RLS y la restricción anti-sobreventa**, que un volcado
de datos no trae.

⚠️ El esquema de un branch `--schema-only` es el de **producción hoy**, no el
del commit del respaldo. Si el respaldo es viejo y el esquema cambió mucho, los
insert que sobren una columna van a fallar — fuerte y claro, que es como tiene
que ser. En ese caso, en vez de un branch: creá un **proyecto nuevo** de Neon
vacío, hacé `git checkout <commit del encabezado>` y corré `npm run db:migrar`
ahí, para levantar exactamente el esquema que le corresponde a ese archivo.

### 4.4 Aplicar los datos

```bash
npm run db:restaurar -- respaldo.sql
```

Va todo en **una** transacción. Al final, el propio archivo cuenta las filas de
cada tabla y las compara con las que había cuando se tomó el respaldo: si no dan
exactas, levanta una excepción y **no queda nada a medias**. En pantalla vas a
ver `Respaldo verificado: N filas en M tablas.` — si ese renglón no aparece,
algo falló.

Si tenés `psql` a mano, es equivalente y aguanta archivos más grandes:

```bash
psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f respaldo.sql
```

Después, el rol de la aplicación (no existe en un branch nuevo) y la
comprobación de aislamiento:

```bash
npm run db:rol          # crea app_runtime e imprime la DATABASE_URL
npm run db:verificar    # rol sin BYPASSRLS + RLS forzado + policies + anti-sobreventa
```

**`db:rol` no es opcional.** Si la app se conecta con `neondb_owner` —el rol que
te da el panel— RLS no se aplica y cada hotel ve los datos de los demás. La app
se niega a arrancar así, pero mejor no llegar a probarlo.

### 4.5 Volver a producción

Cambiá `DATABASE_URL` (la del pooler, rol `app_runtime`) y
`DATABASE_URL_UNPOOLED` en Vercel apuntando al branch restaurado, y redeployá.
Después: entrá al panel, mirá una reserva, un pedido y un gasto, y recién ahí
avisá que está resuelto.

### 4.6 Si preferís pg_dump

`scripts/respaldar.mts` existe porque en esta máquina no hay `pg_dump` ni
`psql`, y un respaldo que hay que instalar algo para correr es un respaldo que
no se corre. Pero si los tenés, pg_dump es mejor herramienta: trae esquema y
datos juntos, en un solo archivo.

```bash
# Respaldo completo (esquema + datos), formato comprimido
pg_dump "$DATABASE_URL_UNPOOLED" \
  --format=custom --no-owner --no-privileges \
  --file="respaldos/hotel-saas-$(date -u +%Y-%m-%dT%H-%M-%SZ).dump"

# Restauración sobre un branch VACÍO — sin db:migrar antes: el dump trae el esquema
pg_restore --dbname="$DATABASE_URL_UNPOOLED" \
  --no-owner --no-privileges --single-transaction \
  respaldos/hotel-saas-2026-09-05T06-00-00Z.dump

npm run db:rol
npm run db:verificar
```

`--no-owner --no-privileges` porque los roles no son los mismos entre branches;
por eso `db:rol` después.

**La trampa de pg_dump:** se niega a trabajar contra un servidor más nuevo que
él. Comprobá antes:

```bash
pg_dump --version
psql "$DATABASE_URL_UNPOOLED" -Atc "select version()"
```

Si el cliente es más viejo, el respaldo falla con *server version mismatch*.
Ese es justamente el motivo por el que el respaldo automático usa el script y no
pg_dump: el día que Neon actualice el motor, un cron con pg_dump empieza a
fallar sin que nadie haya tocado nada.

---

## 5. Recuperar unas filas sin pisar el resto

**Este es el caso normal.** Se borraron los gastos de un día, o un pedido. El
resto de la base siguió trabajando: hay reservas nuevas, pagos nuevos.
Restaurar el respaldo entero encima **borraría todo eso**. Por eso
`npm run db:restaurar` se niega a correr sobre una base que ya tiene hoteles.

El procedimiento es: **traer las filas desde una copia, no reemplazar la base.**

### 5.1 Una copia de dónde sacarlas

Cualquiera de las dos:

- Un branch de Neon al instante anterior (sección 3.2), si entra en la ventana.
- Un branch vacío con el volcado restaurado (sección 4.3 y 4.4).

### 5.2 Generar los INSERT desde la copia

Conectado **a la copia**, con el rol dueño. Postgres escribe los literales, así
no hay que pelear con comillas, decimales ni zonas horarias:

```sql
-- Ejemplo: los gastos del 3 de septiembre de un hotel
select format(
         'insert into public.gastos (id, hotel_id, habitacion_id, descripcion, monto, fecha) '
         'values (%L, %L, %L, %L, %L, %L);',
         id, hotel_id, habitacion_id, descripcion, monto, fecha
       )
  from public.gastos
 where hotel_id = '<uuid del hotel>'
   and fecha >= '2026-09-03' and fecha < '2026-09-04';
```

**Copiá el `id` original.** Reinsertar con el mismo UUID mantiene intactas todas
las referencias y hace que reintentar sea seguro: si alguna fila ya volvió,
choca contra la clave primaria en vez de duplicarse.

### 5.3 Aplicarlos en producción

Con el rol dueño (`DATABASE_URL_UNPOOLED`), porque `app_runtime` está sujeto a
RLS y los insert rebotarían contra la policy. Siempre dentro de una transacción,
y mirando el conteo antes de confirmar:

```sql
begin;
-- pegar acá los insert generados
select count(*) from public.gastos where hotel_id = '<uuid>' and fecha::date = '2026-09-03';
-- si el número es el que esperabas:
commit;
-- si no:
rollback;
```

### 5.4 El orden importa, y hay dos trampas

**Orden:** padres antes que hijos, igual que en el volcado.
`clientes` → `reservas`; `pedidos` → `items_pedido`;
`stock` → `movimientos_stock`.

**Trampa 1 — el pedido borrado ya devolvió el stock.** `DELETE /api/pedidos/{id}`
llama a `reponerStockDePedido` **antes** de borrar: las unidades volvieron al
stock y quedó un `movimientos_stock` de reposición. Volver a insertar el pedido
**no descuenta el stock de nuevo**, así que si lo restaurás sin más, el sistema
queda con unidades de más. Decidí las dos cosas juntas: o restaurás el pedido y
volvés a descontar a mano, o dejás la reposición y anotás que ese pedido volvió
solo como registro contable.

**Trampa 2 — `movimientos_stock.pedido_id` quedó en `NULL`.** El
`on delete set null` lo desenganchó cuando se borró el pedido, y reinsertar el
pedido con el mismo id **no lo vuelve a enganchar solo**. Cuáles eran esos
movimientos hay que mirarlo en la copia:

```sql
update public.movimientos_stock set pedido_id = '<uuid del pedido>'
 where id in ('<uuid mov 1>', '<uuid mov 2>');
```

---

## 6. Cada cuánto correrlo

| Cuándo | Cómo | Qué cubre |
|---|---|---|
| **Todos los días, 06:00 UTC (03:00 ART)** | automático, `.github/workflows/respaldo.yml` | el piso. Se pierde como máximo un día. |
| **Antes de cada `npm run db:migrar` contra producción** | `npm run db:respaldar`, a mano | la migración que sale mal. Es el momento de mayor riesgo del sistema y es 100 % predecible. |
| **Antes de cualquier SQL a mano en producción** | `npm run db:respaldar`, a mano | vos, a las 3 de la mañana, con un `where` de más. |
| **Una vez por mes** | bajar el artefacto del día y guardarlo afuera | el artefacto de GitHub se borra a los 90 días. Sin este paso no hay archivo histórico. |
| **Una vez por trimestre** | restaurar de verdad y anotar la fecha en la sección 10 | que el respaldo sirva. Un respaldo que nunca se restauró es una hipótesis. |

**Por qué diario y no cada hora:** las primeras 6 horas ya las cubre el
historial de Neon, mejor que cualquier volcado. El volcado está para lo que Neon
no cubre, y ahí la diferencia entre perder 1 hora o 24 no cambia la decisión —
lo que cambia es tener el archivo o no tenerlo.

Correrlo a mano:

```bash
npm run db:respaldar                                # → respaldos/hotel-saas-<fecha>.sql
npm run --silent db:respaldar -- --a-stdout > x.sql # a stdout
npm run db:respaldar -- --salida /ruta/archivo.sql  # a una ruta puntual
npx tsx scripts/respaldar.mts --ayuda
```

⚠️ **El `--silent` con `--a-stdout` no es decorativo.** Sin él, `npm run`
imprime su encabezado (`> hotel-saas@0.1.0 db:respaldar`) al principio del
archivo, eso no es SQL válido, y el `.sql` entero deja de poder restaurarse. Se
descubre el día que hace falta. Si preferís no acordarte:
`npx tsx scripts/respaldar.mts --a-stdout > archivo.sql` no pasa por npm.

Y **el respaldo corre con el rol dueño** (`DATABASE_URL_UNPOOLED`), al revés
que la aplicación: las 11 tablas de dominio tienen RLS con FORCE, así que con
`app_runtime` saldrían **vacías, sin ningún error**. El script lo verifica y se
planta antes de escribir nada.

---

## 7. Dónde guardarlo

**Un respaldo guardado en el mismo lugar que el original no es un respaldo.**
Ni en Neon (ni en otro branch, ni en otro proyecto de la misma cuenta), ni en el
repositorio.

`respaldos/` está en `.gitignore` y tiene que seguir estando. Adentro hay
nombres, DNI, teléfonos y correos de huéspedes, hashes de contraseñas, hashes
de las claves de API del chatbot y los datos bancarios de cobro de cada hotel.
Un respaldo commiteado por error queda en el historial de git **para siempre**,
incluso después de borrarlo.

Orden recomendado, de lo que ya está hecho a lo que hay que decidir:

1. **Artefacto de GitHub Actions** *(escrito y listo; **no corre hasta cargar
   los dos secretos** — sección 8)* — cifrado con AES-256 antes de subirse,
   retención 90 días. Gratis en este volumen. Limitación real: no es un archivo
   histórico, y lo puede bajar cualquiera con acceso de lectura al repositorio
   (por eso va cifrado).
2. **Una copia mensual en un disco propio, cifrada** *(a mano, 2 minutos)* — es
   lo que sobrevive a perder también la cuenta de GitHub.
3. **Un bucket externo** (Cloudflare R2 o Backblaze B2, los dos con capa
   gratuita) — la opción prolija cuando haya volumen. Hoy es infraestructura de
   más. [A DEFINIR: si se toma esta opción, hace falta decidir proveedor y
   cargar las credenciales como secretos del workflow.]

Lo que **no** va: mandarlo por WhatsApp o por mail, dejarlo en una carpeta
compartida sin cifrar, o subirlo a un Drive personal sin cifrar. Son datos
personales de terceros (Ley 25.326).

**La passphrase (`RESPALDO_PASSPHRASE`) va en un gestor de contraseñas, no en el
repositorio ni en este archivo.** Sin ella los respaldos no se abren, y no hay a
quién pedírsela. Generarla:

```bash
openssl rand -base64 32
```

---

## 8. El cron: por qué GitHub Actions y no `vercel.json`

Está en `.github/workflows/respaldo.yml`. **No se agregó a `vercel.json`, a
propósito:**

1. **El plan Hobby permite 2 crons por cuenta y `vercel.json` ya declara 3**
   (`purgar-intentos`, `checkout`, `suscripciones`). Ya hay uno que Vercel
   ignora, y no avisa cuál. Un cuarto empeora un problema que ya existe. Si el
   respaldo fuera un cron de Vercel, habría que **sacar `purgar-intentos`** (es
   el único prescindible: sin él la tabla `limites_intentos` crece, nada más) o
   pasar a plan Pro. Ninguna de las dos hace falta.
2. **Una función serverless no tiene dónde dejar el archivo.** Habría que
   subirlo a un bucket: credenciales en Vercel y más código que mantener.
3. **Y la razón de fondo: el respaldo no puede depender de la misma plataforma
   que aloja la app.** Si el día malo es "se perdió el acceso a Vercel", un
   respaldo que corre en Vercel se pierde con él.

GitHub Actions no tiene límite de crons, es gratis en este volumen, ya tiene el
repositorio y guarda secretos y artefactos.

### Encenderlo (una vez, 10 minutos)

**Settings → Secrets and variables → Actions → New repository secret:**

| Secreto | Qué es |
|---|---|
| `DATABASE_URL_UNPOOLED` | La connection string del rol **dueño** (`neondb_owner`), endpoint **directo** (sin `-pooler`). Sale del panel de Neon. |
| `RESPALDO_PASSPHRASE` | `openssl rand -base64 32`. Guardala también en el gestor de contraseñas. |

Después: pestaña **Actions → Respaldo de la base → Run workflow**, para
comprobar que anda antes de confiar en el horario.

### Lo que hay que saber de este secreto

`DATABASE_URL_UNPOOLED` es la credencial más poderosa del sistema. Cualquiera
que pueda hacer push a este repositorio puede escribir un workflow que la use y
llevarse toda la base. Es un riesgo consciente y aceptado porque el equipo es
chico; **el día que haya más gente con permiso de escritura, esto se revisa.**

La alternativa prolija sería un rol de solo lectura dedicado al respaldo. En
Neon no es directo: para leer las tablas de dominio hay que saltear RLS, y
`BYPASSRLS` solo lo puede otorgar un superusuario, que Neon no da. El camino
posible es agregar en `drizzle/siempre/aislamiento.sql` una policy permisiva de
solo lectura para ese rol:

```sql
create policy respaldo_lectura on <tabla> for select to app_respaldo using (true);
```

Si algún día se hace: **hay que adaptar `verificarQueSeVeTodo()` en
`scripts/respaldar.mts`**, porque hoy comprueba `row_security_active()` y con
ese rol daría `true` (RLS activo) aunque la policy lo deje leer todo — el script
se plantaría sin motivo. [A DEFINIR: si vale la pena, y cuándo.]

### Cómo se entera uno de que el respaldo dejó de correr

Los dos modos de falla, en orden de probabilidad:

1. **GitHub apaga los crons de un repositorio sin actividad por 60 días.** Manda
   un correo cuando lo hace y se reactiva con un botón en la pestaña Actions.
   Si el proyecto entra en pausa unos meses, esto pasa seguro.
2. **El job falla.** GitHub le manda un correo al dueño del repositorio. El job
   está escrito para fallar en rojo si falta un secreto, si el volcado sale sin
   un solo `insert`, o si no hay archivo para subir — un respaldo vacío no puede
   contar como éxito.

Lo que **no** hay: un aviso si el workflow simplemente nunca corrió. Por eso
está el chequeo mensual de la sección 6: cuando bajás la copia del mes, estás
verificando de paso que siga corriendo. (`/api/cron/estado` monitorea los crons
de Vercel; el respaldo no corre ahí, así que no aparece.)

---

## 9. Costo: pagarle a Neon vs. mantener volcados propios

### Opción A — seguir en Free y mantener volcados propios

| Concepto | Costo |
|---|---|
| Neon Free | USD 0 |
| GitHub Actions (repo privado, plan Free) | 2.000 minutos/mes incluidos; este job usa ~2 min por corrida ≈ **60 min/mes**. USD 0. [A DEFINIR: confirmar el tope vigente del plan del repositorio.] |
| Almacenamiento de artefactos | 500 MB incluidos en el plan Free. Con la base de hoy (pocos hoteles, volcado cifrado del orden de los KB) sobra. **Si el volcado llega a ~5 MB, 90 días de retención son ~450 MB y el margen se termina.** Mitigación: bajar `retention-days` a 14. [A DEFINIR: precio del almacenamiento extra de GitHub.] |
| **Total en dinero** | **≈ USD 0 / mes** |
| **Total en trabajo** | ~15 min/mes (bajar la copia mensual) + ~30 min/trimestre (probar una restauración) |

### Opción B — Neon Launch

| Concepto | Cuenta | Costo estimado |
|---|---|---|
| Cómputo | 0,25 CU × ~12 h/día × 30 = 90 CU-h × USD 0,106 | **≈ USD 9,50 / mes** |
| — si el compute nunca se suspendiera | 0,25 CU × 730 h = 182,5 CU-h | ≈ USD 19,35 / mes |
| Almacenamiento | ~0,3 GB × USD 0,35 | ≈ USD 0,11 / mes |
| Historial 7 días | ~0,2 GB-mes × USD 0,20 | ≈ USD 0,04 / mes |
| **Total** | | **≈ USD 10 a 20 / mes** |

[A DEFINIR: el tamaño real de la base y las horas de cómputo consumidas. Están
en el panel de Neon → Usage, y convierten estos números en la factura de verdad.
Hasta mirar eso, el rango de arriba es una estimación.]

### Lo que esta tabla dice de verdad

**La retención cuesta centavos. Lo que cuesta es el cómputo.** Pasar a Launch no
se paga por los 7 días de historial: se paga por salir del tope de 100 CU-hora
del plan Free, que hoy es el único mecanismo capaz de dejar a un hotel sin base
en la mitad del mes. Los 7 días vienen de yapa.

Y al revés: **el volcado propio no compite con la retención de Neon.** Cubre
cosas distintas —perder Neon, el error viejo, la corrupción lenta— que ningún
plan cubre. Comparar "pagar Launch" contra "mantener volcados" es comparar mal:
no son alternativas.

---

## 10. Recomendación

Sin vueltas, para este SaaS: pocos hoteles, ya cobra, un solo desarrollador.

**1. Las dos cosas, no una.** Cubren fallas distintas y ninguna reemplaza a la
otra. Cualquier plan que elija una sola deja un agujero.

**2. Encendé el workflow hoy.** Diez minutos, dos secretos, costo cero. Es lo
único que sobrevive a perder la cuenta de Neon, y es la diferencia entre "lo
recuperamos" y "se perdió" en el caso del gasto borrado el lunes que se nota el
miércoles. No hay ninguna razón para postergarlo.

**3. Pasá a Launch ahora, y no por los respaldos.** El sistema ya le cobra a
gente. El plan Free tiene 100 CU-hora por mes y cuando se agotan **la base se
suspende hasta el mes siguiente**: una recepción con huéspedes en el mostrador y
la aplicación caída, sin que nadie haya hecho nada mal. Diez a veinte dólares al
mes contra una suscripción cobrada no es una discusión. Los 7 días de historial
son un beneficio secundario y bienvenido.

**4. No pagues Scale por los 30 días de retención.** La diferencia entre 7 y 30
días la cubre el volcado diario, que ya es gratis. Scale se justifica por otras
cosas (más cómputo, más branches); comprarlo por la retención es pagar dos veces
lo mismo.

**5. Probá una restauración completa antes de fin de mes y anotá la fecha acá
abajo.** El procedimiento entero está en la sección 4 y son 15 minutos contra un
branch nuevo. Un respaldo que nunca se restauró no es un respaldo: es una
intención. Este es el punto que más se saltea y el único que de verdad convierte
todo lo anterior en algo que funciona.

**6. Y ahí parate.** Un volcado diario cifrado a un artefacto alcanza para un
SaaS con pocos hoteles. Montar un bucket, rotación propia, alertas y
verificación automática de restauración es trabajo de cuando haya treinta
hoteles, no tres, y cada pieza de más es una pieza que se puede romper en
silencio. Lo único que sí conviene agendar es bajar una copia por mes a un disco
propio, porque el artefacto se borra a los 90 días.

**Lo que NO haría:** meter el respaldo como cron de Vercel. Habría que sacar
otro cron o pagar plan Pro, y el respaldo quedaría atado a la misma plataforma
de la que tiene que protegerte.

### Restauraciones probadas

Anotá acá cada vez que restaures de verdad. Si esta lista está vacía dentro de
tres meses, el sistema no tiene respaldos: tiene archivos.

| Fecha | Quién | Desde | Resultado |
|---|---|---|---|
| — | — | — | *(todavía ninguna — es el pendiente número uno)* |

---

## 11. Problemas conocidos

**El respaldo salió vacío / "0 filas en 0 tablas".**
El rol de la connection string está sujeto a RLS. Estás usando `DATABASE_URL`
(`app_runtime`) en vez de `DATABASE_URL_UNPOOLED` (`neondb_owner`). El script
normalmente se planta antes con un mensaje explícito; si igual llegaste a un
archivo vacío, no lo guardes: no sirve.

**"El rol de esta conexión no puede leer N tabla(s)".**
Lo mismo que arriba, detectado a tiempo. Es al revés que en la aplicación y es a
propósito: la app necesita un rol que **no** pueda saltear el aislamiento, y el
respaldo necesita uno que **sí**.

**"Esta base ya tiene N hotel(es) cargados".**
El archivo se restaura sobre una base **vacía**. Si querés recuperar unas filas
dentro de una base que sigue viva, el procedimiento es otro: sección 5.

**`db:migrar` muere con `type "categoria_stock" already exists` (o
`relation "hoteles" already exists`).**
Estás sobre un branch `--schema-only`: el esquema ya está pero el registro de
migraciones vino vacío, y el migrador quiere crear todo de nuevo. Corré una vez
`npm run db:migrar -- --marcar-aplicadas` y después `npm run db:migrar` normal.
Sección 4.3.

**"Esta base todavía no tiene el esquema" al restaurar.**
Al revés que el anterior: corriste `--marcar-aplicadas` sobre una base
realmente vacía, así que las migraciones quedaron marcadas sin haberse
ejecutado. En un proyecto nuevo ese flag no va. Se arregla borrando las filas
de `drizzle.__drizzle_migrations` y corriendo `npm run db:migrar` a secas, o
directamente tirando el branch y empezando de nuevo (es gratis).

**"Hay un ciclo de claves foráneas entre: ...".**
Alguien agregó una FK que cierra un ciclo y no existe orden de inserción que lo
respete. Hay que declarar una de esas claves como
`deferrable initially deferred`, o romper el ciclo.

**"aviso ESTE RESPALDO NO INCLUYE: ...".**
Apareció en el esquema una tabla particionada, foránea o una vista
materializada. El script solo vuelca tablas comunes y avisa en vez de saltearlas
en silencio. Hay que enseñarle a manejarla o usar pg_dump para esa parte.

**Quedó un archivo `.sql.parcial` en `respaldos/`.**
El volcado se cortó a la mitad. **No sirve** — por eso no tiene nombre de
respaldo bueno. Borralo y volvé a correr.

**El restore tarda muchísimo o se queda sin memoria.**
`npm run db:restaurar` manda el archivo entero en un solo mensaje. Con archivos
de decenas de MB, usá `psql` (sección 4.4), que va por partes.

---

## Archivos

| Archivo | Qué es |
|---|---|
| `scripts/respaldar.mts` | El volcado y la restauración. El comentario de arriba de todo explica cada decisión. |
| `.github/workflows/respaldo.yml` | El cron diario. |
| `.gitignore` | `respaldos/` y `*.sql.parcial`. **No lo saques.** |
| `drizzle/`, `scripts/migrar.mts` | El esquema. El volcado son solo datos. |
| `scripts/crear-rol-app.mts` (`npm run db:rol`) | Crea `app_runtime`. Obligatorio después de restaurar en un branch nuevo. |
| `scripts/verificar-aislamiento.mts` (`npm run db:verificar`) | Confirma que el aislamiento quedó bien. |
