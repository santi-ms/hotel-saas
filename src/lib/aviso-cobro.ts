import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { eventosPago, hoteles, usuarios } from "@/db/schema";
import { enviarCorreo, escaparHtml } from "./correo";

/*
 * El correo de "no pudimos cobrarte".
 *
 * POR QUÉ ESTÁ ACÁ Y NO EN EL CRON
 *
 * El cron avisa de lo que pasa por calendario (la prueba que se termina, la
 * gracia que se agota). Este aviso lo dispara un hecho externo: Mercado Pago
 * rechazó el cobro, y de eso nos enteramos por webhook.
 *
 * Faltaba, y era el hueco más caro del ciclo de cobro: el hotel entraba en los
 * siete días de gracia sin recibir un solo mensaje, y se enteraba recién cuando
 * el sistema pasaba a solo lectura. Es exactamente el reclamo "a mí nunca me
 * avisaron", con razón.
 *
 * LA CLAVE DE IDEMPOTENCIA
 *
 * Mercado Pago reintenta un cobro rechazado varias veces, y cada rechazo llega
 * como un webhook distinto. Sin idempotencia serían tres o cuatro mails
 * idénticos en una semana.
 *
 * La clave usa `graciaHasta`, que es estable dentro de un mismo episodio: el
 * efecto "fallo" del webhook solo se aplica desde "activa" o desde una prueba
 * vigente, así que un segundo rechazo no la mueve. Un episodio nuevo —otro mes,
 * otra tarjeta— sí genera una fecha distinta y por lo tanto un aviso nuevo.
 */
export async function avisarCobroFallido(entrada: {
  hotelId: string;
  suscripcionId: string;
  graciaHasta: Date;
  /** Origen público de la app, para el enlace al panel. */
  origen: string;
}): Promise<void> {
  // WHERE por hotelId explícito: `usuarios` está fuera de RLS. Sin él, este
  // correo saldría a los dueños de todos los hoteles.
  const dueños = await db
    .select({ email: usuarios.email, nombre: usuarios.nombre })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.hotelId, entrada.hotelId),
        eq(usuarios.rol, "dueño"),
        eq(usuarios.activo, true),
      ),
    );

  // Sin destinatarios no se quema la clave: si mañana hay un dueño activo, el
  // aviso sale entonces.
  if (dueños.length === 0) return;

  const dia = entrada.graciaHasta.toISOString().slice(0, 10);

  const [reserva] = await db
    .insert(eventosPago)
    .values({
      proveedorEventoId: `aviso:cobro-fallido:${entrada.suscripcionId}:${dia}`,
      tipo: "aviso:cobro-fallido",
      suscripcionId: entrada.suscripcionId,
      resultado: "pendiente",
    })
    .onConflictDoNothing({ target: eventosPago.proveedorEventoId })
    .returning({ id: eventosPago.id });

  if (!reserva) return;

  const [hotel] = await db
    .select({ nombre: hoteles.nombre })
    .from(hoteles)
    .where(eq(hoteles.id, entrada.hotelId))
    .limit(1);

  const panel = `${entrada.origen.replace(/\/$/, "")}/suscripcion`;
  const fecha = entrada.graciaHasta.toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const parrafos = [
    "Hola.",
    `No pudimos cobrar la suscripción de ${hotel?.nombre ?? "tu hotel"}. ` +
      "Suele ser una tarjeta vencida o sin límite disponible.",
    `Podés seguir usando el sistema con normalidad hasta el ${fecha}. ` +
      "Después de esa fecha pasa a modo consulta: vas a poder ver todo, pero " +
      "no cargar reservas ni pedidos nuevos.",
    "Nada se borra y no perdés ningún dato. Con actualizar el medio de pago " +
      "vuelve a funcionar todo.",
  ];

  const cierre = "Revisá el medio de pago desde el panel:";

  let entregados = 0;

  for (const dueño of dueños) {
    const nombre = dueño.nombre?.trim();
    const suyos = [...parrafos];
    if (nombre) suyos[0] = `Hola, ${nombre}.`;

    try {
      // enviarCorreo devuelve false en vez de tirar cuando Resend rechaza o
      // falta configuración. Contar el await como entrega dejaría un registro
      // que dice "enviado" con cero correos salidos, y ese registro es
      // justamente lo que se mira cuando alguien dice que no le avisaron.
      const salio = await enviarCorreo({
        para: dueño.email,
        asunto: `No pudimos cobrar la suscripción — ${hotel?.nombre ?? "tu hotel"}`,
        texto: `${suyos.join("\n\n")}\n\n${cierre}\n${panel}`,
        html:
          suyos.map((p) => `<p>${escaparHtml(p)}</p>`).join("") +
          `<p>${cierre}</p><p><a href="${escaparHtml(panel)}">${escaparHtml(panel)}</a></p>`,
      });
      if (salio) entregados++;
    } catch {
      // Un correo que no sale no puede tumbar el procesamiento del webhook:
      // el cambio de estado ya ocurrió y es lo que importa.
    }
  }

  await db
    .update(eventosPago)
    .set({
      resultado:
        entregados > 0
          ? `enviado a ${entregados} de ${dueños.length}`
          : `SIN ENTREGAR: 0 de ${dueños.length}`,
    })
    .where(eq(eventosPago.id, reserva.id));
}
