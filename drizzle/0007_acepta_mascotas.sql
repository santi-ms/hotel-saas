-- hoteles.acepta_mascotas: si el hotel recibe mascotas.
--
-- En el sistema original no existia porque era un solo hotel que si las
-- recibia, y el port arrastro eso: la pagina publica de reservas le ofrecia
-- "Viajo con mascota" a los huespedes de cualquier hotel, con recargo y todo.
-- El dueno del producto lo marco: la mayoria de los hoteles no las acepta.
--
-- Default FALSE para todos, a proposito: es el caso comun, y prender algo que
-- el hotel no ofrece es peor que apagarlo por defecto. El hotel que si las
-- recibe lo prende en Configuracion, y recien ahi la pagina de reservas
-- pregunta y el servidor acepta una reserva con mascota.
--
-- ORDEN: al reves que 0005 y 0006. Es un ADD COLUMN con default, inofensivo
-- para el codigo viejo, asi que se aplica ANTES de desplegar el codigo que la
-- lee. Si se desplegara primero, cada consulta del hotel pediria una columna
-- que todavia no existe.

ALTER TABLE "hoteles" ADD COLUMN "acepta_mascotas" boolean DEFAULT false NOT NULL;
