-- Saca el chatbot de WhatsApp: las tablas claves_api y chat_sessions, y el
-- índice único sobre hoteles.whatsapp_numero.
--
-- Lo que había no era un chatbot: era la API que un bot usaría si alguien lo
-- armara, lo alojara en n8n y lo conectara a un número de WhatsApp Business
-- por su cuenta. Para un dueño de hotel de 10 a 30 habitaciones eso no es una
-- función, y la landing lo vendía como si lo fuera. El dueño del producto lo
-- vio y pidió sacarlo entero: de la landing, del panel, de la API y de acá.
--
-- claves_api guardaba los hashes de las claves con las que el bot se
-- autenticaba; chat_sessions, el estado de cada conversación por teléfono.
-- Nada de eso lo lee otra parte del sistema.
--
-- LA COLUMNA whatsapp_numero SE QUEDA. Nació para el bot (resolver de qué
-- hotel era un mensaje entrante) pero la página pública de reservas la usa
-- como botón "Escribirle al hotel" para el huésped, que es contacto y no
-- chatbot. Lo que se va es el índice único global: era para que un mismo
-- número no resolviera a dos hoteles, y como contacto no tiene por qué ser
-- único. Los datos de cobro (pago_alias, pago_cbu_cvu, pago_titular) también
-- se quedan: la reserva web se los muestra al huésped para la seña.
--
-- El valor "whatsapp" del enum origen_cliente queda: Postgres no permite
-- quitar un valor de un enum sin reconstruir el tipo, y ya nadie lo escribe.
--
-- ORDEN: el código dejó de leer estas tablas en el commit anterior a esta
-- migración y eso se despliega ANTES de aplicarla. Como con 0005, nunca hay
-- una versión en vuelo pidiendo una tabla que no existe.

ALTER TABLE "chat_sessions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "claves_api" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "chat_sessions" CASCADE;--> statement-breakpoint
DROP TABLE "claves_api" CASCADE;--> statement-breakpoint
DROP INDEX "hoteles_whatsapp_key";
