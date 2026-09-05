CREATE TYPE "public"."accion_reserva" AS ENUM('creada', 'editada', 'cancelada', 'checkout', 'pago');--> statement-breakpoint
CREATE TABLE "auditoria_reservas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"reserva_id" uuid NOT NULL,
	"accion" "accion_reserva" NOT NULL,
	"usuario_id" uuid,
	"origen" text DEFAULT 'panel' NOT NULL,
	"cambios" text,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auditoria_reservas" ADD CONSTRAINT "auditoria_reservas_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auditoria_reservas" ADD CONSTRAINT "auditoria_reservas_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auditoria_reservas_hotel_idx" ON "auditoria_reservas" USING btree ("hotel_id");--> statement-breakpoint
CREATE INDEX "auditoria_reservas_reserva_idx" ON "auditoria_reservas" USING btree ("reserva_id","fecha");