import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Hotel, TriangleAlert } from "lucide-react";
import { formatearMoneda } from "@/lib/moneda";
import { precioDeLista } from "@/lib/precio";

import { MARCA } from "@/lib/marca";
/*
 * Términos y condiciones — BORRADOR PARA REVISIÓN LEGAL.
 *
 * CÓMO ESTÁ ESCRITO ESTO, Y POR QUÉ IMPORTA AL EDITARLO:
 *
 * Cada afirmación de esta página se puede verificar leyendo el código. No hay
 * cláusulas copiadas de otro contrato ni promesas que el sistema no cumpla. Lo
 * que todavía no está decidido va marcado con <ADefinir> y bien visible: un
 * hueco declarado le sirve al abogado, una cláusula inventada es un riesgo.
 *
 * Dónde verificar cada cosa, por si hay que confirmarla dentro de seis meses:
 *   - prueba de 30 días y gracia de 7      → src/lib/suscripcion.ts (DIAS_*)
 *   - qué significa cada estado            → evaluarAcceso(), mismo archivo
 *   - el 402 en las escrituras             → src/lib/api.ts (rutaProtegida)
 *   - por qué el bot y el formulario web
 *     siguen escribiendo en modo consulta  → src/lib/api.ts: el 402 lo aplica
 *                                            SOLO rutaProtegida; rutaBot y
 *                                            rutaPublica no miran suscripción
 *   - el precio y su moneda                → src/lib/precio.ts, la misma
 *                                            fuente que lee la landing
 *   - qué correos existen de verdad        → los cinco llamadores de
 *                                            enviarCorreo(): auth/recuperar,
 *                                            usuarios/[id]/password,
 *                                            cron/suscripciones,
 *                                            lib/registro-cron y
 *                                            lib/aviso-cobro (éste último sí
 *                                            avisa el cobro rebotado, lo
 *                                            dispara el webhook)
 *   - dos roles fijos, sin permisos finos  → POST /api/usuarios impone
 *                                            rol "empleado" y rechaza el campo
 *   - quién mueve los estados              → src/app/api/cron/suscripciones y
 *                                            src/app/api/webhooks/mercadopago
 *   - baja, y por qué el proveedor primero → src/app/api/suscripcion/cancelar
 *   - alta, rol impuesto, email único      → src/app/api/auth/registro
 *   - desactivación total de una cuenta    → hoteles.activo en schema.ts
 *
 * SI CAMBIÁS EL COMPORTAMIENTO, CAMBIÁ EL TEXTO. Una página de términos que
 * describe un sistema que ya no existe es peor que no tener ninguna.
 *
 * La ruta está en PUBLICAS_INFORMATIVAS de src/proxy.ts: se ve sin sesión (que
 * es todo el punto — la lee quien todavía está evaluando contratar) y tampoco
 * rebota al panel a quien sí tiene sesión.
 */

export const metadata: Metadata = {
  title: `Términos y condiciones — ${MARCA}`,
  description:
    "Condiciones de uso: prueba gratis, precio, qué pasa si no se paga y " +
    "cómo darse de baja.",
};

const ACTUALIZADO = "5 de septiembre de 2026";

const CONTACTO = "santinomartins539@gmail.com";

/*
 * Los títulos viven en un solo lugar: el índice y los encabezados salen de acá,
 * así no puede pasar que el índice diga una cosa y la sección otra. Los ids son
 * las anclas de la URL — no los cambies sin motivo, quedan pegados en correos y
 * en respuestas a clientes.
 */
const SECCIONES = {
  servicio: "1. Qué es este servicio y para quién es",
  quien: "2. Quién presta el servicio",
  alta: "3. Cómo se abre una cuenta y quién manda en ella",
  prueba: "4. La prueba gratis de 30 días",
  precio: "5. Precio, cobro y renovación",
  impago: "6. Qué pasa si un mes no se cobra",
  baja: "7. Dar de baja la suscripción",
  datos: "8. Los datos de tus huéspedes son tuyos",
  obligaciones: "9. Lo que te toca a vos",
  disponibilidad: "10. Disponibilidad, mantenimiento y copias de seguridad",
  responsabilidad: "11. Hasta dónde respondemos",
  cambios: "12. Cambios en el servicio y en estos términos",
  suspension: "13. Desactivación de una cuenta",
  ley: "14. Ley aplicable y jurisdicción",
  contacto: "15. Contacto",
} as const;

type IdSeccion = keyof typeof SECCIONES;

export default function Terminos() {
  // Mismo origen que la landing y que el cobro. Escribir el importe a mano acá
  // sería repetir el error que este párrafo denunciaba: tres lugares diciendo
  // precios distintos, y encima uno de ellos con valor contractual.
  const precio = precioDeLista();

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <header className="border-b border-outline-variant">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-primary-container rounded-lg flex items-center justify-center">
              <Hotel className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            <span className="font-extrabold text-on-surface tracking-tight">
              {MARCA}
            </span>
          </Link>
          <Link
            href="/"
            className="flex items-center gap-1.5 text-sm font-medium text-on-surface-variant hover:text-on-surface transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Volver al inicio
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16 w-full">
        <h1 className="text-3xl font-extrabold text-on-surface tracking-tight mb-6">
          Términos y condiciones
        </h1>

        <AvisoBorrador />

        <Indice />

        <div className="mt-12 space-y-10">
          <Seccion id="servicio">
            <P>
              {MARCA} es un sistema web para administrar un
              alojamiento: reservas y calendario, señas y cobros, pedidos del
              restobar, stock, gastos, informes, un chatbot de WhatsApp que toma
              reservas y un buscador de disponibilidad para el sitio web del
              hotel.
            </P>
            <P>
              Se contrata <strong>por alojamiento</strong>. Es para quien
              explota un alojamiento —hotel, hostel, cabañas, complejo
              turístico— y lo usa como herramienta de trabajo. No es un producto
              para consumidores finales.
            </P>
            <P>
              El huésped que reserva no es cliente nuestro: es cliente del
              hotel. Nosotros no vendemos alojamiento, no cobramos estadías y no
              somos parte de la relación entre el hotel y su huésped.
            </P>
            <P>
              Al crear una cuenta aceptás estos términos. Si los aceptás en
              nombre de una empresa, declarás que podés obligarla.
            </P>
          </Seccion>

          <Seccion id="quien">
            <P>
              El servicio lo presta{" "}
              <ADefinir>
                razón social, CUIT, domicilio legal y datos de inscripción de
                quien presta el servicio
              </ADefinir>
              .
            </P>
            <P>
              Contacto para todo lo relacionado con estos términos: <Mail />.{" "}
              <ADefinir>
                casilla de contacto definitiva del negocio. La que figura hoy es
                una cuenta personal, no una casilla institucional
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="alta">
            <P>
              La cuenta se abre desde <Ruta>/registro</Ruta> con cuatro datos:
              nombre del alojamiento, tu nombre, tu email y una contraseña de al
              menos 10 caracteres. No se pide tarjeta.
            </P>
            <Lista>
              <li>
                <strong>
                  Quien registra el alojamiento queda como dueño.
                </strong>{" "}
                El rol no se elige ni se puede pedir: lo impone el sistema.
              </li>
              <li>
                <strong>El dueño crea los usuarios de recepción.</strong> Lo que
                ve cada uno <em>no</em> se configura de a uno: hay dos roles
                fijos y el panel crea siempre empleados. Un empleado carga
                reservas, pedidos, gastos y actividades y ve el stock y las
                tarifas; la analítica del negocio, el listado de facturación del
                restobar, la administración de usuarios, la configuración del
                hotel, las claves del chatbot y la suscripción son solo del
                dueño. Si alguien necesita ver menos que eso, hoy el sistema no
                lo permite.
              </li>
              <li>
                <strong>Un email pertenece a un solo alojamiento.</strong> Es lo
                que permite entrar con email y contraseña, sin tener que
                escribir además el nombre del hotel. Si administrás dos
                alojamientos, hoy necesitás dos cuentas con dos emails
                distintos.
              </li>
              <li>
                Sos responsable de lo que hagan los usuarios que creaste y de
                cuidar las contraseñas. Si sospechás que alguien entró sin
                permiso, avisanos y cambiá las contraseñas.
              </li>
            </Lista>
          </Seccion>

          <Seccion id="prueba">
            <P>
              Todo alojamiento nuevo arranca con{" "}
              <strong>30 días corridos</strong> de prueba, contados desde el
              alta. No se pide tarjeta ni medio de pago para probar, y durante
              la prueba el sistema funciona completo: se carga y se modifica
              todo con normalidad.
            </P>
            <P>
              Te avisamos por correo cuando falta una semana o menos, y otra vez
              el día que se termina. Los avisos van al dueño.
            </P>
            <P>
              Cuando la prueba se termina y no hay suscripción activa, la cuenta
              pasa a <strong>modo consulta</strong>: seguís entrando y viendo
              todo, pero no cargás cosas nuevas. Es lo mismo que se explica en
              la sección 6. <strong>No se borra nada</strong> y el acceso no se
              corta.
            </P>
          </Seccion>

          <Seccion id="precio">
            <P>
              Terminada la prueba, el servicio se paga por{" "}
              <strong>suscripción mensual, por alojamiento</strong>. El cobro es
              automático a través de <strong>Mercado Pago</strong>: el dueño
              autoriza el débito una sola vez, en el sitio de Mercado Pago, y a
              partir de ahí se cobra una vez por mes hasta que se dé de baja.
            </P>
            <Lista>
              <li>
                <strong>
                  Los datos de la tarjeta no pasan por nuestro servidor.
                </strong>{" "}
                Se cargan en Mercado Pago. Nosotros no los vemos, no los
                guardamos y no los podemos usar.
              </li>
              <li>
                <strong>El importe queda congelado al suscribirte.</strong> Si
                mañana cambia el precio de lista, lo que paga un alojamiento ya
                suscripto no cambia solo.
              </li>
              <li>
                El estado de tu suscripción, el importe y el último movimiento
                registrado se ven en <Ruta>/suscripcion</Ruta>, dentro del
                panel.
              </li>
            </Lista>
            <P>
              <strong>Precio de lista:</strong>{" "}
              {precio ? (
                <>
                  {formatearMoneda(precio.monto, precio.moneda)}{" "}
                  {precio.moneda} por mes, por alojamiento. Es lo que paga quien
                  se suscribe hoy, y el mismo número que muestra la página de
                  precios: los dos salen del mismo valor configurado en el
                  servidor. Si ya estabas suscripto, lo que se te debita es el
                  importe congelado del punto anterior, que puede ser distinto
                  de éste.
                </>
              ) : (
                <ADefinir>
                  el precio vigente. El servidor tiene el precio mal
                  configurado, así que hoy no hay un importe que publicar acá
                  sin inventarlo
                </ADefinir>
              )}
            </P>
            <P>
              <strong>Impuestos y comprobantes:</strong>{" "}
              <ADefinir>
                si el precio incluye o no IVA y otros impuestos, qué comprobante
                se emite, a nombre de quién y cuándo. Hoy el sistema no emite
                ningún comprobante
              </ADefinir>
            </P>
            <P>
              <strong>Aumentos:</strong>{" "}
              <ADefinir>
                con cuánta anticipación se avisa un cambio de precio a un
                alojamiento ya suscripto y qué puede hacer si no lo acepta
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="impago">
            <P>
              Esta sección conviene leerla despacio, porque es donde la mayoría
              de los servicios te deja afuera y este no lo hace.
            </P>
            <P>
              <strong>
                No pagar no te corta el acceso ni borra tus datos.
              </strong>{" "}
              Del otro lado del mostrador hay una recepción que a las ocho de la
              mañana necesita saber quién hace check-in ese día. Cortar de raíz
              por un cobro rebotado sería dejar a un hotel sin poder atender a
              sus huéspedes, y la mayoría de los cobros que rebotan son tarjetas
              vencidas, no gente que se quiere ir.
            </P>
            <P>Lo que pasa, en orden:</P>
            <Lista ordenada>
              <li>
                <strong>Rebota el cobro.</strong> Seguís trabajando exactamente
                igual durante <strong>7 días corridos</strong>. Te avisamos por
                correo al dueño y en el panel aparece un aviso con los días que
                quedan. Si Mercado Pago reintenta y vuelve a rebotar dentro del
                mismo episodio no te llega un correo por cada intento: sale uno
                solo.
              </li>
              <li>
                <strong>Pasan esos 7 días sin regularizar.</strong> La cuenta
                pasa a <strong>modo consulta</strong> y te avisamos por correo
                el mismo día.
              </li>
            </Lista>
            <P>
              <strong>Qué es exactamente el modo consulta:</strong>
            </P>
            <Lista>
              <li>Entrás con tu usuario y el de tu recepción, como siempre.</li>
              <li>
                Ves todo: las reservas del día, el calendario, el historial, los
                clientes, los pedidos, el stock y los informes. También podés
                exportar a CSV las pantallas que ya lo permiten.
              </li>
              <li>
                No podés <strong>cargar ni modificar</strong>: reservas,
                pedidos, gastos, stock, clientes, usuarios ni configuración.
              </li>
              <li>
                Sí podés, siempre: ver tu suscripción, activarla y darte de
                baja. Bloquear eso sería encerrarte afuera y después pedirte que
                entres.
              </li>
              <li>
                El bloqueo está en el servidor, no en la pantalla: la API
                responde lo mismo a quien la llame directo. No es que se
                escondan los botones.
              </li>
              <li>
                <strong>
                  El chatbot de WhatsApp y el formulario de reservas de tu sitio
                  web siguen funcionando y siguen creando reservas.
                </strong>{" "}
                El modo consulta alcanza a los usuarios del panel, no a esos dos
                canales: entran por una clave de API o por el slug del hotel, sin
                sesión, y el sistema no les mira la suscripción. En la práctica
                significa que te pueden seguir entrando reservas que después no
                vas a poder editar ni cancelar desde el panel hasta regularizar.
              </li>
            </Lista>
            <P>
              <strong>Tus datos quedan intactos.</strong> Nada se borra, nada se
              archiva y nada se degrada por falta de pago. Cuando regularizás,
              volvés a escribir enseguida —puede tardar hasta un minuto en
              destrabarse— y seguís donde estabas.
            </P>
            <P>
              <ADefinir>
                hasta cuándo se conserva una cuenta que queda en modo consulta y
                nunca vuelve a pagar. Hoy no hay plazo, ni borrado automático,
                ni aviso previo de eliminación: la cuenta queda ahí
                indefinidamente. Hay que definir plazo, aviso y procedimiento —
                y después implementarlo
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="baja">
            <P>
              <strong>Te podés dar de baja cuando quieras</strong>, desde{" "}
              <Ruta>/suscripcion</Ruta> en el panel. No hay permanencia mínima
              ni penalidad por irte.
            </P>
            <Lista>
              <li>
                <strong>
                  Seguís usando el sistema completo hasta que termine el mes que
                  ya pagaste.
                </strong>{" "}
                Si te das de baja el día 3 y tu período está pago hasta el 28,
                hasta el 28 cargás y modificás con normalidad. La pantalla te
                muestra esa fecha.
              </li>
              <li>
                Cuando ese período se termina, la cuenta pasa a modo consulta:
                seguís viendo todo, no cargás nada nuevo.
              </li>
              <li>
                <strong>Tus datos siguen ahí.</strong> Si volvés a activar la
                suscripción, seguís donde dejaste.
              </li>
              <li>
                La baja se hace primero en Mercado Pago y recién después en
                nuestro sistema. Si Mercado Pago no confirma que el débito quedó
                cancelado, no te decimos que te diste de baja: preferimos un
                error visible antes que darte por dado de baja mientras te
                siguen debitando.
              </li>
            </Lista>
            <P>
              <strong>Devoluciones:</strong>{" "}
              <ADefinir>
                si se devuelve algo cuando alguien se da de baja a mitad de mes.
                Hoy no hay ninguna devolución implementada ni prometida: el
                período pago se usa hasta el final y no se reintegra
              </ADefinir>
            </P>
            <P>
              <strong>Baja de la cuenta y borrado de datos:</strong> dar de baja
              la suscripción <em>no</em> borra los datos.{" "}
              <ADefinir>
                cómo se pide el borrado definitivo de una cuenta, en cuánto
                tiempo se hace, si antes se entrega una copia de los datos y qué
                queda guardado por obligación legal o contable. Hoy no existe ni
                el procedimiento ni la pantalla ni el endpoint: hay que
                definirlo y construirlo
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="datos">
            <P>
              Los datos que cargás —tus huéspedes, tus reservas, tus ventas— son
              tuyos. Nosotros los procesamos para que el sistema funcione y para
              nada más: no los vendemos, no los cedemos, no los usamos para
              publicidad y no los mezclamos con los de otro alojamiento.
            </P>
            <P>
              En términos de la ley 25.326 de protección de datos personales:
              del dato del huésped{" "}
              <strong>
                el responsable sos vos y nosotros somos el encargado del
                tratamiento
              </strong>
              . Vos decidís qué datos pedís y para qué; nosotros los tratamos
              por tu cuenta. Qué significa eso en la práctica, y qué te toca
              hacer a vos, está explicado en la{" "}
              <Link
                href="/privacidad"
                className="font-semibold text-primary-container hover:text-primary transition-colors"
              >
                política de privacidad
              </Link>
              , que es parte de estos términos.
            </P>
            <P>
              Al usar el servicio te comprometés a cargar datos que tenés
              derecho a tratar, a informarle a tus huéspedes lo que la ley te
              exige, y a atender los pedidos de acceso, corrección o supresión
              que ellos te hagan.
            </P>
          </Seccion>

          <Seccion id="obligaciones">
            <Lista>
              <li>
                Usar el servicio para gestionar tu alojamiento, dentro de la
                ley.
              </li>
              <li>
                Mantener el correo del dueño al día: por ahí salen el aviso de
                que la prueba se está por terminar, el del día que se termina,
                el de que un cobro rebotó y el de que la cuenta pasó a modo
                consulta. Si ese correo no llega, no te vas a enterar.
              </li>
              <li>
                Cuidar las contraseñas y darle a cada persona su propio usuario.
                Compartir un usuario entre varias personas rompe la trazabilidad
                de quién cargó cada cosa, que es lo que te salva cuando hay una
                diferencia de caja.
              </li>
              <li>
                Cuidar las claves de API del chatbot. Cada clave es un acceso
                permanente a los endpoints que crean clientes y reservas en tu
                alojamiento. Se muestran una sola vez, se pueden revocar, y
                conviene revocarlas cuando cambia el proveedor que las usa.
              </li>
              <li>
                No intentar acceder a datos de otro alojamiento, ni saturar el
                servicio, ni revender el acceso.{" "}
                <ADefinir>
                  si se permite o no que una administradora contrate una cuenta
                  para operar el alojamiento de un tercero
                </ADefinir>
              </li>
              <li>
                Hacerte cargo de tus obligaciones fiscales y contables. El
                sistema registra tus operaciones para que las administres; no
                emite comprobantes fiscales ni reemplaza a tu contador.
              </li>
            </Lista>
          </Seccion>

          <Seccion id="disponibilidad">
            <P>
              El servicio se presta tal como está, con la disponibilidad que
              efectivamente tenga. Corre sobre servicios de terceros (Vercel
              para la aplicación, Neon para la base de datos) y puede haber
              interrupciones por mantenimiento, por fallas de esos proveedores o
              por errores propios.
            </P>
            <P>
              <strong>Hoy no hay ningún nivel de servicio comprometido.</strong>{" "}
              No hay un porcentaje de disponibilidad garantizado, ni tiempos de
              respuesta pactados, ni compensaciones por caídas. Preferimos
              decirlo antes que publicar un número que nadie mide.
            </P>
            <P>
              <ADefinir>
                si se va a comprometer un SLA: qué porcentaje de disponibilidad,
                cómo se mide, en qué ventana, qué compensación corresponde y en
                qué horario hay soporte. Hoy no hay nada de eso implementado ni
                medido — no completar con un porcentaje de ejemplo
              </ADefinir>
            </P>
            <P>
              El sistema está preparado para reportar los errores del servidor a
              un servicio de monitoreo, para enterarnos nosotros y no cuando
              llama el cliente. Ese reporte depende de una variable de entorno:
              si no está configurada en producción, el error queda solamente en
              el registro del servidor. Está anotado como pendiente en la{" "}
              <Link
                href="/privacidad#proveedores"
                className="font-semibold text-primary-container hover:text-primary transition-colors"
              >
                política de privacidad
              </Link>
              .
            </P>
            <P>
              <strong>Copias de seguridad:</strong>{" "}
              <ADefinir>
                qué copias hay, cada cuánto, cuánto se conservan, hasta qué
                momento se puede restaurar y si eso se probó alguna vez. Hoy
                dependemos de lo que ofrezca el proveedor de la base de datos:
                no hay una política escrita ni una restauración probada de
                nuestra parte, así que acá no se puede prometer nada
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="responsabilidad">
            <P>
              Estas son las condiciones de hecho que el texto legal definitivo
              tiene que contemplar:
            </P>
            <Lista>
              <li>
                El sistema es una herramienta de gestión. No sustituye tus
                registros contables ni fiscales, ni tus obligaciones ante
                organismos públicos.
              </li>
              <li>
                El chatbot de WhatsApp funciona a través de servicios que{" "}
                <strong>no operamos nosotros</strong>: la conexión con WhatsApp
                se hace con herramientas de terceros que se contratan aparte. Si
                esa conexión se cae, el chatbot deja de responder aunque el
                sistema esté funcionando.
              </li>
              <li>
                El buscador de disponibilidad y el formulario de reservas
                dependen también de tu propio sitio web, que no administramos.
              </li>
              <li>
                Los precios, las condiciones de reserva, las políticas de
                cancelación y lo que le cobrás a tus huéspedes los definís vos.
              </li>
            </Lista>
            <P>
              <ADefinir>
                el límite de responsabilidad: si hay tope y de cuánto (por
                ejemplo, los importes pagados en los últimos N meses), qué daños
                quedan excluidos y qué pasa con los casos que la ley no permite
                limitar. Lo tiene que redactar el abogado — no copiar un tope de
                otro contrato
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="cambios">
            <P>
              El servicio se sigue desarrollando: se agregan funciones, se
              corrigen cosas y algunas pantallas cambian. Cuando un cambio te
              afecte de verdad —el precio, la forma de cobro, o algo que dejás
              de poder hacer— te lo avisamos por correo al dueño.
            </P>
            <P>
              <ADefinir>
                con cuánta anticipación se avisa un cambio en estos términos, si
                el silencio cuenta como aceptación y qué puede hacer un
                alojamiento que no acepta el cambio
              </ADefinir>
            </P>
            <P>
              La fecha de última actualización está arriba de todo.{" "}
              <ADefinir>
                si se conservan las versiones anteriores del contrato y dónde se
                consultan. Hoy no se guarda ninguna
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="suspension">
            <P>
              El sistema tiene una desactivación total de cuenta, distinta del
              modo consulta: con ella deja de poder entrar cualquier usuario del
              alojamiento, deja de funcionar la recuperación de contraseña, y
              dejan de responder el chatbot y el formulario de reservas del
              sitio web.
            </P>
            <P>
              Hoy esa desactivación solo se puede aplicar a mano sobre la base
              de datos: no hay pantalla ni proceso automático que la dispare, y
              la falta de pago <strong>no</strong> la dispara.
            </P>
            <P>
              <ADefinir>
                en qué casos se desactiva una cuenta (uso ilegal, falta de pago
                prolongada, orden judicial), con qué aviso previo, por cuánto
                tiempo, cómo se revierte y qué pasa con los datos mientras dura.
                Hoy no hay ninguna regla escrita
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="ley">
            <P>
              <ADefinir>
                ley aplicable y tribunales competentes. Lo define el abogado.
                Datos para esa decisión: el servicio está pensado para
                alojamientos de Argentina, la privacidad se apoya en la ley
                25.326, el cobro se hace por Mercado Pago, la aplicación corre
                en la región de San Pablo de Vercel y la relación es entre
                empresas, no de consumo
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="contacto">
            <P>
              Por dudas sobre estas condiciones, por la facturación o para pedir
              la baja: <Mail />.
            </P>
            <P>
              Si estás evaluando contratar y necesitás precisiones sobre algo
              que acá figura como pendiente, escribinos y te lo contestamos por
              escrito.
            </P>
          </Seccion>
        </div>
      </main>
    </div>
  );
}

/* ─────────── PIEZAS DE LA PÁGINA ─────────── */

function AvisoBorrador() {
  return (
    <div className="bg-amber-50 border border-amber-300 rounded-2xl p-5 sm:p-6 mb-10">
      <div className="flex items-start gap-3">
        <TriangleAlert
          className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="space-y-2 text-sm leading-relaxed text-amber-950">
          <p className="font-bold">
            Borrador pendiente de revisión legal. Todavía no es un contrato
            vigente.
          </p>
          <p>
            El texto describe cómo funciona el sistema hoy y cada afirmación se
            puede verificar contra el código. Lo que falta decidir está marcado
            así:{" "}
            <span className="bg-amber-200 text-amber-950 font-semibold rounded px-1">
              [A DEFINIR: …]
            </span>
            . Son decisiones pendientes, no descuidos.
          </p>
          <p className="text-amber-800">Última actualización: {ACTUALIZADO}.</p>
        </div>
      </div>
    </div>
  );
}

function Indice() {
  return (
    <nav
      aria-label="Contenido de la página"
      className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 sm:p-7"
    >
      <p className="text-xs font-semibold text-outline uppercase tracking-wide mb-4">
        En esta página
      </p>
      <ol className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
        {Object.entries(SECCIONES).map(([id, titulo]) => (
          <li key={id}>
            <a
              href={`#${id}`}
              className="text-on-surface-variant hover:text-primary-container transition-colors"
            >
              {titulo}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Seccion({
  id,
  children,
}: {
  id: IdSeccion;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="text-xl font-extrabold text-on-surface tracking-tight mb-4">
        {SECCIONES[id]}
      </h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="text-on-surface-variant leading-relaxed">{children}</p>;
}

function Lista({
  children,
  ordenada = false,
}: {
  children: React.ReactNode;
  ordenada?: boolean;
}) {
  const clases =
    "space-y-2.5 text-on-surface-variant leading-relaxed pl-5 marker:text-outline " +
    (ordenada ? "list-decimal" : "list-disc");

  return ordenada ? (
    <ol className={clases}>{children}</ol>
  ) : (
    <ul className={clases}>{children}</ul>
  );
}

/** Marcador de decisión pendiente. Que se vea de lejos es todo el punto. */
function ADefinir({ children }: { children: React.ReactNode }) {
  return (
    // box-decoration-clone: estos marcadores son largos y siempre cortan en
    // varias líneas. Sin esto el borde y el relleno se dibujan una sola vez
    // alrededor de todo el bloque y queda ilegible.
    <mark className="bg-amber-100 text-amber-950 border border-amber-300 rounded px-1.5 py-0.5 box-decoration-clone">
      <strong>[A DEFINIR:</strong> {children}
      <strong>]</strong>
    </mark>
  );
}

function Ruta({ children }: { children: React.ReactNode }) {
  return (
    <code className="bg-surface-container text-on-surface rounded px-1.5 py-0.5 text-[0.9em]">
      {children}
    </code>
  );
}

function Mail() {
  return (
    <a
      href={`mailto:${CONTACTO}`}
      className="font-semibold text-primary-container hover:text-primary transition-colors break-all"
    >
      {CONTACTO}
    </a>
  );
}
