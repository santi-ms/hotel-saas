-- ============================================================================
-- Imposibilitar la sobreventa a nivel de base de datos.
--
-- Correr después de las migraciones de tablas:
--     psql "$DATABASE_URL_UNPOOLED" -f drizzle/0002_reservas_solapamiento.sql
--
-- EL PROBLEMA
-- Hay tres caminos que crean reservas (el panel de gestión, la reserva web y
-- el chatbot de WhatsApp) y los tres hacen lo mismo: un SELECT que busca
-- reservas solapadas y, si no encuentra ninguna, un INSERT. Entre esas dos
-- sentencias hay una ventana. Dos personas que reservan la misma habitación
-- para las mismas fechas en el mismo segundo pasan las dos la verificación y
-- quedan las dos con la reserva confirmada.
--
-- En un hotel chico es raro, pero no es teórico: pasa justo en los momentos de
-- demanda alta, que es cuando más caro sale. El huésped llega y no hay pieza.
--
-- LA SOLUCIÓN
-- Una restricción de exclusión. Postgres rechaza el segundo INSERT sin
-- importar cuántos procesos escriban a la vez ni desde dónde. No depende de
-- que la aplicación se acuerde de verificar: cualquier camino que intente
-- solapar dos reservas activas de la misma habitación falla.
--
-- POR QUÉ '[)'
-- El rango incluye el check-in y excluye el check-out. Es lo que hace que la
-- reserva que termina el día 10 y la que empieza el día 10 NO se consideren
-- superpuestas, que es como funciona un hotel de verdad.
--
-- POR QUÉ EL WHERE
-- Las reservas canceladas no ocupan la habitación. Sin este filtro, cancelar y
-- volver a reservar las mismas fechas sería imposible.
--
-- QUÉ TIENE QUE HACER LA APLICACIÓN
-- Al violarse, Postgres devuelve el código 23P01 (exclusion_violation). Los
-- endpoints que crean o mueven reservas tienen que capturarlo y traducirlo a
-- un 409 con un mensaje entendible, o el usuario ve un error 500 genérico.
-- ============================================================================

-- Necesaria para poder combinar en un mismo índice GiST la igualdad de dos
-- uuid con el solapamiento de un rango.
create extension if not exists btree_gist;

alter table reservas
  drop constraint if exists reservas_sin_solapamiento;

alter table reservas
  add constraint reservas_sin_solapamiento
  exclude using gist (
    hotel_id      with =,
    habitacion_id with =,
    tstzrange(fecha_checkin, fecha_checkout, '[)') with &&
  )
  where (estado <> 'cancelada');

-- ─────────── VERIFICACIÓN ───────────
-- Debe devolver exactamente una fila.

select
  conname   as restriccion,
  contype   as tipo,
  pg_get_constraintdef(oid) as definicion
from pg_constraint
where conname = 'reservas_sin_solapamiento';
