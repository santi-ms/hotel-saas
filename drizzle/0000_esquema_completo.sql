CREATE TYPE "public"."categoria_stock" AS ENUM('bebidas', 'comidas');--> statement-breakpoint
CREATE TYPE "public"."estado_actividad" AS ENUM('pendiente', 'en_progreso', 'completada');--> statement-breakpoint
CREATE TYPE "public"."estado_pedido" AS ENUM('PENDIENTE', 'PAGADO', 'CANCELADO');--> statement-breakpoint
CREATE TYPE "public"."estado_reserva" AS ENUM('activa', 'completada', 'cancelada');--> statement-breakpoint
CREATE TYPE "public"."origen_cliente" AS ENUM('manual', 'web', 'whatsapp');--> statement-breakpoint
CREATE TYPE "public"."plan" AS ENUM('trial', 'basico', 'pro');--> statement-breakpoint
CREATE TYPE "public"."prioridad" AS ENUM('baja', 'media', 'alta');--> statement-breakpoint
CREATE TYPE "public"."rol" AS ENUM('dueño', 'empleado');--> statement-breakpoint
CREATE TYPE "public"."tipo_movimiento" AS ENUM('entrada', 'salida', 'ajuste', 'venta');--> statement-breakpoint
CREATE TABLE "actividades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"titulo" text NOT NULL,
	"descripcion" text,
	"estado" "estado_actividad" DEFAULT 'pendiente' NOT NULL,
	"prioridad" "prioridad" DEFAULT 'media' NOT NULL,
	"fecha_creacion" timestamp with time zone DEFAULT now() NOT NULL,
	"fecha_vencimiento" timestamp with time zone,
	"creado_por" uuid NOT NULL,
	"asignado_a" uuid
);
--> statement-breakpoint
CREATE TABLE "chat_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"phone" text NOT NULL,
	"estado" text DEFAULT 'INICIO' NOT NULL,
	"checkin" text,
	"checkout" text,
	"personas" integer,
	"mascota" boolean,
	"habitacion_id" uuid,
	"nombre_huesped" text,
	"dni" text,
	"ultimo_mensaje_id" text,
	"reserva_id" uuid,
	"bot_pausado" boolean DEFAULT false NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claves_api" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"hash" text NOT NULL,
	"nombre" text,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL,
	"ultimo_uso_en" timestamp with time zone,
	"revocada_en" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "clientes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"dni" text,
	"celular" text NOT NULL,
	"patente" text,
	"email" text,
	"origen" "origen_cliente" DEFAULT 'manual' NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gastos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"habitacion_id" uuid,
	"descripcion" text NOT NULL,
	"monto" double precision NOT NULL,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "habitaciones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"tipo" text NOT NULL,
	"precio" double precision,
	"precio_minimo" double precision,
	"precio_maximo" double precision,
	"capacidad" integer DEFAULT 2 NOT NULL,
	"descripcion" text
);
--> statement-breakpoint
CREATE TABLE "hoteles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nombre" text NOT NULL,
	"slug" text NOT NULL,
	"plan" "plan" DEFAULT 'trial' NOT NULL,
	"zona_horaria" text DEFAULT 'America/Argentina/Buenos_Aires' NOT NULL,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"extra_mascota_por_noche" double precision DEFAULT 7000 NOT NULL,
	"porcentaje_sena" double precision DEFAULT 0.5 NOT NULL,
	"hora_checkout" integer DEFAULT 10 NOT NULL,
	"pago_alias" text,
	"pago_cbu_cvu" text,
	"pago_titular" text,
	"whatsapp_numero" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items_pedido" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"pedido_id" uuid NOT NULL,
	"stock_id" uuid,
	"descripcion" text NOT NULL,
	"cantidad" integer DEFAULT 1 NOT NULL,
	"precio_unitario" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "limites_intentos" (
	"clave" text PRIMARY KEY NOT NULL,
	"intentos" integer DEFAULT 0 NOT NULL,
	"ventana_desde" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "movimientos_stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"stock_id" uuid NOT NULL,
	"tipo" "tipo_movimiento" NOT NULL,
	"cantidad_anterior" integer NOT NULL,
	"cantidad_nueva" integer NOT NULL,
	"diferencia" integer NOT NULL,
	"cantidad_solicitada" integer,
	"motivo" text,
	"pedido_id" uuid,
	"usuario_id" uuid,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pedidos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"detalle" text,
	"monto" double precision NOT NULL,
	"habitacion_id" uuid,
	"externo" boolean DEFAULT false NOT NULL,
	"forma_pago" text,
	"estado" "estado_pedido" DEFAULT 'PENDIENTE' NOT NULL,
	"pagado_en" timestamp with time zone,
	"usuario_id" uuid,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "reservas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"cliente_id" uuid,
	"habitacion_id" uuid NOT NULL,
	"fecha_checkin" timestamp with time zone NOT NULL,
	"fecha_checkout" timestamp with time zone NOT NULL,
	"sena" double precision DEFAULT 0 NOT NULL,
	"total_estadia" double precision NOT NULL,
	"forma_pago" text NOT NULL,
	"nombre_huesped" text,
	"origen" text,
	"estado" "estado_reserva" DEFAULT 'activa' NOT NULL,
	"observaciones" text,
	"mascota" boolean DEFAULT false NOT NULL,
	"cantidad_personas" integer,
	"codigo_confirmacion" text,
	"checkout_automatico" boolean DEFAULT false NOT NULL,
	"checkout_realizado_en" timestamp with time zone,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"nombre_producto" text NOT NULL,
	"categoria" "categoria_stock" NOT NULL,
	"cantidad" integer DEFAULT 0 NOT NULL,
	"cantidad_minima" integer DEFAULT 0 NOT NULL,
	"precio_venta" double precision,
	"eliminado_en" timestamp with time zone,
	"fecha_actualizacion" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usuarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hotel_id" uuid NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"nombre" text,
	"rol" "rol" NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_creado_por_usuarios_id_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_asignado_a_usuarios_id_fk" FOREIGN KEY ("asignado_a") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_habitacion_id_habitaciones_id_fk" FOREIGN KEY ("habitacion_id") REFERENCES "public"."habitaciones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_reserva_id_reservas_id_fk" FOREIGN KEY ("reserva_id") REFERENCES "public"."reservas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claves_api" ADD CONSTRAINT "claves_api_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gastos" ADD CONSTRAINT "gastos_habitacion_id_habitaciones_id_fk" FOREIGN KEY ("habitacion_id") REFERENCES "public"."habitaciones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habitaciones" ADD CONSTRAINT "habitaciones_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items_pedido" ADD CONSTRAINT "items_pedido_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items_pedido" ADD CONSTRAINT "items_pedido_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items_pedido" ADD CONSTRAINT "items_pedido_stock_id_stock_id_fk" FOREIGN KEY ("stock_id") REFERENCES "public"."stock"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_stock_id_stock_id_fk" FOREIGN KEY ("stock_id") REFERENCES "public"."stock"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_stock" ADD CONSTRAINT "movimientos_stock_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_habitacion_id_habitaciones_id_fk" FOREIGN KEY ("habitacion_id") REFERENCES "public"."habitaciones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservas" ADD CONSTRAINT "reservas_habitacion_id_habitaciones_id_fk" FOREIGN KEY ("habitacion_id") REFERENCES "public"."habitaciones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock" ADD CONSTRAINT "stock_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_hotel_id_hoteles_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hoteles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "actividades_hotel_idx" ON "actividades" USING btree ("hotel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_sessions_hotel_phone_key" ON "chat_sessions" USING btree ("hotel_id","phone");--> statement-breakpoint
CREATE INDEX "chat_sessions_mensaje_idx" ON "chat_sessions" USING btree ("ultimo_mensaje_id");--> statement-breakpoint
CREATE UNIQUE INDEX "claves_api_hash_key" ON "claves_api" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "claves_api_hotel_idx" ON "claves_api" USING btree ("hotel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "clientes_hotel_dni_celular_key" ON "clientes" USING btree ("hotel_id","dni","celular");--> statement-breakpoint
CREATE INDEX "clientes_hotel_idx" ON "clientes" USING btree ("hotel_id");--> statement-breakpoint
CREATE INDEX "clientes_hotel_celular_idx" ON "clientes" USING btree ("hotel_id","celular");--> statement-breakpoint
CREATE INDEX "gastos_hotel_idx" ON "gastos" USING btree ("hotel_id");--> statement-breakpoint
CREATE INDEX "gastos_hotel_fecha_idx" ON "gastos" USING btree ("hotel_id","fecha");--> statement-breakpoint
CREATE UNIQUE INDEX "habitaciones_hotel_numero_key" ON "habitaciones" USING btree ("hotel_id","numero");--> statement-breakpoint
CREATE INDEX "habitaciones_hotel_idx" ON "habitaciones" USING btree ("hotel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hoteles_slug_key" ON "hoteles" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "hoteles_whatsapp_key" ON "hoteles" USING btree ("whatsapp_numero");--> statement-breakpoint
CREATE INDEX "items_pedido_pedido_idx" ON "items_pedido" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "movimientos_stock_hotel_idx" ON "movimientos_stock" USING btree ("hotel_id");--> statement-breakpoint
CREATE INDEX "movimientos_stock_stock_idx" ON "movimientos_stock" USING btree ("stock_id");--> statement-breakpoint
CREATE INDEX "movimientos_stock_pedido_idx" ON "movimientos_stock" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "movimientos_stock_hotel_fecha_idx" ON "movimientos_stock" USING btree ("hotel_id","fecha");--> statement-breakpoint
CREATE INDEX "movimientos_stock_hotel_tipo_fecha_idx" ON "movimientos_stock" USING btree ("hotel_id","tipo","fecha");--> statement-breakpoint
CREATE INDEX "pedidos_hotel_idx" ON "pedidos" USING btree ("hotel_id");--> statement-breakpoint
CREATE INDEX "pedidos_hotel_fecha_idx" ON "pedidos" USING btree ("hotel_id","fecha");--> statement-breakpoint
CREATE INDEX "reservas_hotel_idx" ON "reservas" USING btree ("hotel_id");--> statement-breakpoint
CREATE INDEX "reservas_disponibilidad_idx" ON "reservas" USING btree ("hotel_id","habitacion_id","fecha_checkin","fecha_checkout");--> statement-breakpoint
CREATE INDEX "reservas_hotel_checkin_idx" ON "reservas" USING btree ("hotel_id","fecha_checkin");--> statement-breakpoint
CREATE INDEX "reservas_hotel_estado_checkout_idx" ON "reservas" USING btree ("hotel_id","estado","fecha_checkout");--> statement-breakpoint
CREATE UNIQUE INDEX "reservas_hotel_codigo_key" ON "reservas" USING btree ("hotel_id","codigo_confirmacion");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_hotel_producto_key" ON "stock" USING btree ("hotel_id","nombre_producto");--> statement-breakpoint
CREATE INDEX "stock_hotel_idx" ON "stock" USING btree ("hotel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "usuarios_email_key" ON "usuarios" USING btree ("email");--> statement-breakpoint
CREATE INDEX "usuarios_hotel_idx" ON "usuarios" USING btree ("hotel_id");