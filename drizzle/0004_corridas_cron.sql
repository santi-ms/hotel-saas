CREATE TABLE "corridas_cron" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tarea" text NOT NULL,
	"iniciado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"terminado_en" timestamp with time zone,
	"ok" boolean,
	"resumen" text,
	"error" text
);
--> statement-breakpoint
CREATE INDEX "corridas_cron_tarea_idx" ON "corridas_cron" USING btree ("tarea","iniciado_en");
