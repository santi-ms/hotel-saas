CREATE TYPE "public"."estado_suscripcion" AS ENUM('prueba', 'activa', 'pago_fallido', 'suspendida', 'cancelada');--> statement-breakpoint
CREATE TABLE "eventos_pago" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proveedor_evento_id" text NOT NULL,
	"tipo" text NOT NULL,
	"cuerpo" text,
	"suscripcion_id" uuid,
	"resultado" text,
	"recibido_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suscripciones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"estado" "estado_suscripcion" DEFAULT 'prueba' NOT NULL,
	"prueba_hasta" timestamp with time zone,
	"inicio_periodo" timestamp with time zone,
	"fin_periodo" timestamp with time zone,
	"gracia_hasta" timestamp with time zone,
	"proveedor_id" text,
	"monto_mensual" double precision,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"cancelada_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "eventos_pago" ADD CONSTRAINT "eventos_pago_suscripcion_id_suscripciones_id_fk" FOREIGN KEY ("suscripcion_id") REFERENCES "public"."suscripciones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "eventos_pago_proveedor_key" ON "eventos_pago" USING btree ("proveedor_evento_id");--> statement-breakpoint
CREATE INDEX "eventos_pago_suscripcion_idx" ON "eventos_pago" USING btree ("suscripcion_id");--> statement-breakpoint
CREATE UNIQUE INDEX "suscripciones_hotel_key" ON "suscripciones" USING btree ("hotel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "suscripciones_proveedor_key" ON "suscripciones" USING btree ("proveedor_id");--> statement-breakpoint
CREATE INDEX "suscripciones_estado_idx" ON "suscripciones" USING btree ("estado");