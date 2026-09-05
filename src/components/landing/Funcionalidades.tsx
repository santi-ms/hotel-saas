import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  CalendarClock,
  Globe,
  MessageCircle,
  PackageSearch,
  Receipt,
  ShieldCheck,
  TrendingUp,
  UtensilsCrossed,
} from "lucide-react";

/*
 * Lo que el sistema hace de verdad, uno a uno con lo que ya está construido:
 * reservas, restobar, stock, gastos, analítica, precios dinámicos, chatbot de
 * WhatsApp, reservas desde el sitio del hotel y roles. Nada de esto es una
 * promesa a futuro.
 *
 * OJO CON LOS DOS ÚLTIMOS BULLETS. Verificar que existe el endpoint no alcanza
 * para prometer la funcionalidad:
 *
 *   - WhatsApp: /api/bot/{mensaje,disponibilidad,reservas} existen y funcionan,
 *     pero los llama un proveedor de mensajería externo (n8n / Evolution API,
 *     ver src/lib/claves-api.ts) con una clave `hs_…` que hoy NO se puede
 *     generar desde ninguna pantalla: `generarClave()` no la llama nadie y
 *     /chatbot todavía no existe como página. O sea que el día del alta el bot
 *     no anda solo.
 *   - Reservas web: /api/publico/disponibilidad y /api/reservas/web son la
 *     API que consume el SITIO INSTITUCIONAL del hotel (lo dice el encabezado
 *     de esos archivos). Este producto no hospeda ninguna página pública de
 *     reservas: no hay ningún page.tsx fuera del panel salvo la landing, el
 *     login y las legales. Prometer "un link" era prometer algo que no se
 *     entrega.
 *
 * Por eso los dos dicen explícitamente que hay una conexión previa. Si algún
 * día se agrega la pantalla de claves y una página pública propia, se puede
 * sacar esa aclaración — no antes.
 */

type Funcionalidad = {
  icono: LucideIcon;
  titulo: string;
  descripcion: string;
};

const FUNCIONALIDADES: Funcionalidad[] = [
  {
    icono: CalendarClock,
    titulo: "Reservas y calendario del día",
    descripcion:
      "Cargá una reserva en segundos. Mirá quién entra y quién sale hoy, y qué señas siguen pendientes de cobrar.",
  },
  {
    icono: UtensilsCrossed,
    titulo: "Restobar con ticket térmico",
    descripcion:
      "Tomá el pedido, imprimí el ticket en la térmica y cargalo directo a la cuenta de la habitación.",
  },
  {
    icono: PackageSearch,
    titulo: "Stock con alertas de mínimo",
    descripcion:
      "Te avisa antes de que te quedes sin producto. Cada entrada, salida, ajuste y venta queda en el historial.",
  },
  {
    icono: Receipt,
    titulo: "Gastos operativos",
    descripcion:
      "Registrá lo que sale de la caja del día a día, para que la plata del negocio no dependa de la memoria de nadie.",
  },
  {
    icono: BarChart3,
    titulo: "Analítica de ocupación e ingresos",
    descripcion:
      "Ocupación, ingresos por día y formas de pago en un panel armado para decidir, no para juntar números sueltos.",
  },
  {
    icono: TrendingUp,
    titulo: "Precios dinámicos",
    descripcion:
      "Cuando el hotel se llena, la tarifa sube sola dentro de los límites que vos definís. Nadie tiene que estar cambiando precios a mano.",
  },
  {
    icono: MessageCircle,
    titulo: "Chatbot de WhatsApp",
    descripcion:
      "El bot que responde disponibilidad y toma reservas ya está hecho. Se conecta al WhatsApp de tu hotel a través de tu proveedor de mensajería: es una configuración inicial, no viene enchufado.",
  },
  {
    icono: Globe,
    titulo: "Reservas desde tu sitio web",
    descripcion:
      "La página que ya tenés se conecta a este calendario: el huésped consulta disponibilidad y reserva desde ahí, y la reserva entra al sistema sola.",
  },
  {
    icono: ShieldCheck,
    titulo: "Roles separados",
    descripcion:
      "El dueño ve la plata del negocio. La recepción ve lo que necesita para atender, y nada más.",
  },
];

export function Funcionalidades() {
  return (
    <section id="funciones" className="bg-surface py-20 lg:py-28 scroll-mt-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="max-w-2xl mb-14">
          <h2 className="text-3xl sm:text-4xl font-extrabold text-on-surface tracking-tight mb-4">
            Todo lo que hoy hacés a mano, en un solo lugar
          </h2>
          <p className="text-on-surface-variant text-lg leading-relaxed">
            Nueve herramientas pensadas para la operación real de un hotel
            chico, no para una empresa de quinientas habitaciones.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FUNCIONALIDADES.map((f) => (
            <TarjetaFuncionalidad key={f.titulo} {...f} />
          ))}
        </div>
      </div>
    </section>
  );
}

function TarjetaFuncionalidad({ icono: Icono, titulo, descripcion }: Funcionalidad) {
  return (
    <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 hover:shadow-md hover:border-primary-container/30 transition-all">
      <div className="w-11 h-11 bg-primary-container/10 rounded-xl flex items-center justify-center mb-4">
        <Icono className="w-5 h-5 text-primary-container" aria-hidden="true" />
      </div>
      <h3 className="font-bold text-on-surface mb-2">{titulo}</h3>
      <p className="text-sm text-on-surface-variant leading-relaxed">{descripcion}</p>
    </div>
  );
}

export default Funcionalidades;
