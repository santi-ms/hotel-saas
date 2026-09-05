-- ============================================================================
-- Row Level Security — aislamiento entre hoteles a nivel de base de datos.
--
-- Correr DESPUÉS de `npm run db:push` (o del primer migrate), porque necesita
-- que las tablas ya existan:
--     psql "$DATABASE_URL_UNPOOLED" -f drizzle/siempre/aislamiento.sql
--
-- POR QUÉ ESTO EXISTE
-- El helper withTenant() ya filtra por hotel en la aplicación. Esto es la
-- segunda capa: si algún día una query se olvida del WHERE hotel_id — que es
-- el bug más común y más caro de un SaaS multi-tenant — Postgres devuelve cero
-- filas en vez de los datos de otro hotel.
--
-- POR QUÉ `FORCE`
-- `ENABLE ROW LEVEL SECURITY` solo no alcanza: el dueño de la tabla las ignora,
-- y la app se conecta justamente con el rol dueño de Neon. `FORCE` aplica las
-- policies también al dueño. Sin FORCE esto sería decorativo.
--
-- CÓMO FALLA
-- current_setting('app.current_hotel_id', true) devuelve NULL si nadie lo fijó.
-- NULL = NULL da NULL, no true, así que fuera de withTenant() no se ve NADA.
-- Falla cerrado, que es como tiene que fallar.
--
-- POR QUÉ EL nullif()
-- Cuando una transacción que hizo set_config(..., true) termina, el valor no
-- vuelve a "no fijado" sino a CADENA VACÍA — y ''::uuid no da NULL, tira error
-- 22P02. En un pool eso significa que la primera consulta sin tenant DESPUÉS de
-- cualquier request explota con un error de casteo en vez de devolver cero
-- filas. Sigue sin filtrar datos, pero convierte un bug de la aplicación en un
-- 500 incomprensible. nullif(..., '') hace que los dos casos (nunca fijado y
-- fijado-y-expirado) se comporten igual.
--
-- ⚠️ ESTO NO ALCANZA SI EL ROL TIENE BYPASSRLS
-- El rol que Neon da por defecto (neondb_owner) es miembro de neon_superuser,
-- que tiene BYPASSRLS. Un rol con ese atributo ignora TODAS las policies, con
-- FORCE y todo. Conectándose así, este archivo entero es decorativo. La
-- aplicación tiene que conectarse con el rol que crea
-- scripts/crear-rol-app.mts. Los tests de tests/aislamiento.test.ts lo
-- verifican.
-- ============================================================================

-- ─────────── TABLAS DE DOMINIO ───────────
-- Acá vive lo que de verdad importa: huéspedes, reservas, plata.

do $$
declare
  t text;
  tablas text[] := array[
    'habitaciones',
    'clientes',
    'reservas',
    'pedidos',
    'items_pedido',
    'gastos',
    'actividades',
    'stock',
    'movimientos_stock',
    'chat_sessions',
    -- Tabla de dominio como cualquier otra: adentro está el nombre del huésped
    -- y los montos que tenía la reserva antes de cada cambio. Que sea "solo
    -- auditoría" no la hace menos sensible; la hace más.
    'auditoria_reservas'
  ];
begin
  foreach t in array tablas loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('drop policy if exists aislamiento_tenant on %I', t);
    execute format(
      'create policy aislamiento_tenant on %I
         using (hotel_id = nullif(current_setting(''app.current_hotel_id'', true), '''')::uuid)
         with check (hotel_id = nullif(current_setting(''app.current_hotel_id'', true), '''')::uuid)',
      t
    );
  end loop;
end $$;

-- ─────────── TABLAS DE AUTENTICACIÓN ───────────
--
-- `hoteles` y `usuarios` quedan DELIBERADAMENTE fuera de RLS.
--
-- El login tiene que buscar un usuario por email ANTES de saber a qué hotel
-- pertenece — es la única consulta legítimamente cross-tenant del sistema.
-- Con FORCE RLS activo esa búsqueda devolvería cero filas y nadie podría
-- entrar. Un SECURITY DEFINER no lo resuelve: FORCE alcanza también al dueño
-- de la función.
--
-- Estas dos tablas quedan protegidas por la aplicación: solo las tocan las
-- rutas de src/app/api/auth/*, que están escritas para eso.
--
-- Por la misma razón quedan fuera `limites_intentos` y `claves_api`: ambas se
-- consultan ANTES de saber quién llama. La segunda es justamente la que
-- traduce la clave de API del chatbot a un hotel_id, así que si estuviera
-- bajo RLS nunca se podría leer y el bot no podría autenticarse nunca.
--
-- CÓMO ENDURECER ESTO (cuando haya clientes pagando, no antes):
--   1. Crear en Neon un rol `app_runtime` que NO sea dueño de las tablas.
--   2. grant select, insert, update, delete on all tables to app_runtime.
--   3. Conectar la app con ese rol (DATABASE_URL apunta a él).
--   4. Activar RLS en hoteles y usuarios SIN force.
--   5. Mover el lookup de login a una función security definer, cuyo dueño
--      sigue siendo el rol original y por lo tanto sí puede saltear las policies.
-- Con eso el aislamiento pasa a ser total y deja de depender del código.

-- ─────────── VERIFICACIÓN ───────────
-- Confirma que quedó aplicado. Las 11 tablas de dominio de la lista de arriba
-- deben aparecer con rowsecurity = true Y forcerowsecurity = true.

select
  c.relname            as tabla,
  c.relrowsecurity     as rls_activo,
  c.relforcerowsecurity as rls_forzado,
  (select count(*) from pg_policies p where p.tablename = c.relname) as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
order by c.relrowsecurity desc, c.relname;
