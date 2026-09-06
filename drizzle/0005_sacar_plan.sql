-- Saca hoteles.plan y el enum trial/basico/pro.
--
-- El producto se vende con un plan único, así que la columna no gateaba
-- nada. Peor: no la escribía nadie, ni el alta ni el webhook ni el cron, así
-- que se quedaba en "trial" desde el default y un hotel que pagaba hacía un
-- año leía "Plan: trial" en su configuración.
--
-- El estado que vale vive en `suscripciones` y lo mantienen el webhook y el
-- cron. No se migra ningún dato porque no había ninguno que valiera: todas
-- las filas decían lo mismo y era falso.
--
-- Se aplica DESPUÉS de que el código dejó de leer la columna (commit 31e90ed),
-- que es el orden que no rompe nada en vuelo.

ALTER TABLE "hoteles" DROP COLUMN "plan";--> statement-breakpoint
DROP TYPE "public"."plan";