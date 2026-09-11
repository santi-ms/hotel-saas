/*
 * El índice de funciones, con el estado real de cada una.
 *
 * LA COLUMNA DE ESTADO ES EL PUNTO DE ESTA SECCIÓN, no la lista.
 *
 * Cualquier landing enumera funciones. Muy pocas dicen cuáles ya andan solas y
 * cuáles necesitan una configuración previa. Decirlo acá arriba, antes de que
 * la persona deje el mail, es lo que hace que no se sienta estafada el día
 * tres. Y es barato: lo único que cuesta es no exagerar.
 *
 * QUÉ SE VERIFICÓ CONTRA EL CÓDIGO, UNA POR UNA:
 *
 *   - Chatbot de WhatsApp: la clave `hs_…` ya se genera sola desde /chatbot
 *     (POST /api/claves-api la crea con generarClave), pero el bot habla con
 *     WhatsApp a través de un proveedor de mensajería externo que hay que
 *     conectar una vez. Por eso "Requiere conexión" y no "Listo".
 *
 *   - Reservas desde la web: esto ANTES decía "requiere conexión" y era
 *     prometer de menos. El producto HOSPEDA la página pública de reservas en
 *     /h/<slug>/reservar; el hotel no necesita tener sitio propio ni conectar
 *     nada. Está listo.
 *
 * Si alguna de estas dos cosas cambia, esta tabla cambia. Una landing que dice
 * "Listo" sobre algo que no lo está es la forma más cara de conseguir un
 * cliente.
 */

type Funcion = {
  n: string;
  titulo: string;
  desc: string;
  estado: "Listo" | "Requiere conexión";
};

const FUNCIONES: Funcion[] = [
  {
    n: "01",
    estado: "Listo",
    titulo: "Reservas y calendario del día",
    desc: "Alta en segundos, control de solapamiento y vista de quién entra y quién sale hoy.",
  },
  {
    n: "02",
    estado: "Listo",
    titulo: "Restobar con ticket térmico",
    desc: "Pedido, impresión en 80 mm y carga automática a la cuenta de la habitación.",
  },
  {
    n: "03",
    estado: "Listo",
    titulo: "Stock con alertas de mínimo",
    desc: "Te avisa antes de que te quedes sin producto. Cada entrada, salida, ajuste y venta queda en el historial.",
  },
  {
    n: "04",
    estado: "Listo",
    titulo: "Gastos operativos",
    desc: "Lo que sale de la caja del día a día, registrado, para que las cuentas del negocio no dependan de la memoria de nadie.",
  },
  {
    n: "05",
    estado: "Listo",
    titulo: "Analítica de ocupación e ingresos",
    desc: "Ocupación, ingresos por día y formas de pago, armados para decidir y no para juntar números sueltos.",
  },
  {
    n: "06",
    estado: "Listo",
    titulo: "Precios dinámicos",
    desc: "Cuando el hotel se llena, la tarifa sube sola dentro de los límites que vos definís.",
  },
  {
    n: "07",
    estado: "Requiere conexión",
    titulo: "Chatbot de WhatsApp",
    desc: "Responde disponibilidad y toma reservas. Se conecta al WhatsApp del hotel a través de tu proveedor de mensajería: es una configuración inicial.",
  },
  {
    n: "08",
    estado: "Listo",
    titulo: "Reservas desde la web",
    desc: "Tu página pública de reservas viene incluida. El huésped consulta disponibilidad y reserva solo, y la reserva entra al mismo calendario.",
  },
  {
    n: "09",
    estado: "Listo",
    titulo: "Roles separados",
    desc: "El dueño ve la plata del negocio. La recepción ve lo que necesita para atender, y nada más.",
  },
];

export function Indice() {
  return (
    <section
      id="funciones"
      className="scroll-mt-4"
      style={{ background: "var(--sistema)" }}
    >
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 py-14 pb-16">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 mb-2">
          <h2 className="text-[30px] font-bold tracking-[-0.03em]">
            Índice de funciones
          </h2>
          <span className="text-[13px]" style={{ color: "var(--tinta-suave)" }}>
            Todo lo que está construido hoy, con su estado real
          </span>
        </div>

        <table className="w-full border-collapse text-[15px]">
          <tbody style={{ color: "var(--tinta-fuerte)" }}>
            {FUNCIONES.map((f, i) => (
              <tr
                key={f.n}
                style={{
                  borderTop:
                    i === 0
                      ? "1px solid var(--tinta)"
                      : "1px solid var(--linea)",
                }}
              >
                <td className="cifra py-3.5 align-top w-11">{f.n}</td>
                <td className="py-3.5 pr-6 font-semibold align-top sm:w-[280px]">
                  {f.titulo}
                </td>
                <td
                  className="hidden md:table-cell py-3.5 pr-6 text-sm leading-[1.5]"
                  style={{ color: "var(--tinta-media)" }}
                >
                  {f.desc}
                </td>
                <td
                  className="py-3.5 text-right align-top text-[13px] font-semibold w-[120px] sm:w-[150px]"
                  style={{
                    color:
                      f.estado === "Listo"
                        ? "var(--tinta-turquesa)"
                        : "var(--tinta-ambar)",
                  }}
                >
                  {f.estado}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default Indice;
