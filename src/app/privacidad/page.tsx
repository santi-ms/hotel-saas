import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Hotel, TriangleAlert } from "lucide-react";
import { MARCA } from "@/lib/marca";
/*
 * Política de privacidad — BORRADOR PARA REVISIÓN LEGAL.
 *
 * QUÉ TIENE DE PARTICULAR ESTE DOCUMENTO: el inventario de datos de más abajo
 * NO es genérico. Cada campo listado existe en src/db/schema.ts. Si agregás una
 * columna que guarde algo de una persona —del huésped o de la gente del hotel—
 * TENÉS QUE AGREGARLA ACÁ. Una política que enumera menos de lo que el sistema
 * guarda es peor que no tener ninguna: es una declaración falsa por escrito.
 *
 * Dónde verificar cada afirmación:
 *   - qué se guarda de cada persona     → src/db/schema.ts (tabla por tabla)
 *   - aislamiento entre hoteles         → src/db/index.ts (withTenant) y
 *                                         drizzle/siempre/aislamiento.sql. OJO:
 *                                         ese archivo pone RLS en 11 tablas de
 *                                         dominio y deja AFUERA hoteles,
 *                                         usuarios, claves_api, tokens_password,
 *                                         limites_intentos, suscripciones y
 *                                         eventos_pago. La sección 7 lo dice.
 *   - contraseñas y sesión              → src/lib/auth.ts, src/lib/token.ts
 *   - IP y email de los intentos        → src/lib/rate-limit.ts (y su cron de
 *                                         purga: borra lo de más de un día)
 *   - qué se le manda a Mercado Pago    → src/lib/mercadopago.ts
 *   - qué se le manda a Resend          → src/lib/correo.ts y sus 3 llamadores
 *   - qué se le manda a Sentry          → src/lib/observar.ts
 *   - el pedido a Google Fonts          → src/app/layout.tsx (<link> de iconos)
 *
 * EL CORAZÓN DEL DOCUMENTO es la sección "roles": bajo la ley 25.326 el HOTEL
 * es el responsable del dato del huésped y este servicio es el ENCARGADO del
 * tratamiento. Sin eso escrito, ante un reclamo de un huésped no está definido
 * quién responde.
 *
 * La ruta está en PUBLICAS_INFORMATIVAS de src/proxy.ts: visible sin sesión y
 * sin rebotar al panel a quien la tiene.
 */

export const metadata: Metadata = {
  title: `Privacidad — ${MARCA}`,
  description:
    "Qué datos guarda el sistema, quién responde por los datos de los " +
    "huéspedes y qué proveedores intervienen.",
};

const ACTUALIZADO = "5 de septiembre de 2026";

const CONTACTO = "santinomartins539@gmail.com";

/*
 * Los títulos viven en un solo lugar: el índice y los encabezados salen de acá.
 * Los ids son anclas de la URL — no los cambies sin motivo.
 */
const SECCIONES = {
  alcance: "1. De qué habla esta política, y de qué no",
  roles: "2. Quién responde por los datos de los huéspedes",
  "datos-huespedes": "3. Qué guarda el sistema de tus huéspedes",
  "datos-hotel": "4. Qué guardamos de vos y de tu equipo",
  origen: "5. De dónde salen esos datos",
  usos: "6. Para qué se usan, y para qué no",
  aislamiento: "7. Cómo se separan los datos de un hotel de los de otro",
  "quien-ve": "8. Quién puede ver los datos",
  proveedores: "9. Los proveedores que intervienen",
  seguridad: "10. Qué medidas de seguridad hay hoy, y cuáles no",
  retencion: "11. Cuánto tiempo se guardan los datos",
  derechos: "12. Derechos sobre los datos y cómo se ejercen",
  incidentes: "13. Si pasa un incidente de seguridad",
  cambios: "14. Cambios en esta política",
  contacto: "15. Contacto",
} as const;

type IdSeccion = keyof typeof SECCIONES;

export default function Privacidad() {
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
          Política de privacidad
        </h1>

        <AvisoBorrador />

        <Indice />

        <div className="mt-12 space-y-10">
          <Seccion id="alcance">
            <P>
              Esta política explica qué datos personales pasan por {MARCA},
              para qué, quién los ve y quién responde por ellos.
            </P>
            <P>Hay dos grupos de personas involucradas, y no es lo mismo:</P>
            <Lista>
              <li>
                <strong>La gente del hotel</strong> —el dueño y los usuarios de
                recepción— que tiene una cuenta en el sistema. De esos datos el
                responsable somos nosotros.
              </li>
              <li>
                <strong>Los huéspedes</strong> del hotel, que nunca entran al
                sistema pero cuyos datos el hotel carga en él. De esos datos{" "}
                <strong>el responsable es el hotel</strong>, y nosotros somos el
                encargado del tratamiento. La sección 2 explica qué significa
                eso.
              </li>
              <li>
                <strong>Quien solo pasa por una página pública</strong> —esta,
                los términos, la página de presentación— o usa el buscador de
                disponibilidad del sitio de un hotel. De esa persona no se guarda
                ninguna ficha. Si usa el buscador de disponibilidad, su dirección
                IP queda en el control de abuso y se borra al día siguiente
                (sección 3). Y en cualquiera de esas páginas su navegador le pide
                la tipografía de los iconos a Google (sección 9).
              </li>
            </Lista>
            <P>
              Si sos huésped de un alojamiento que usa este sistema y querés
              saber qué datos tuyos tiene, tenés que pedírselo a{" "}
              <strong>ese alojamiento</strong>: es quien decide qué se guarda de
              vos. En la sección 12 está explicado.
            </P>
          </Seccion>

          <Seccion id="roles">
            <P>
              La ley 25.326 de protección de datos personales de Argentina
              distingue dos papeles, y todo lo demás depende de cuál te toca.
            </P>
            <div className="grid sm:grid-cols-2 gap-4">
              <Tarjeta titulo="El hotel es el RESPONSABLE">
                Decide qué datos les pide a sus huéspedes, para qué los usa,
                cuánto los quiere conservar y a quién se los muestra. La base de
                datos de huéspedes es suya. Es quien responde ante el huésped y
                ante la autoridad de control.
              </Tarjeta>
              <Tarjeta titulo="Nosotros somos el ENCARGADO">
                Tratamos esos datos por cuenta del hotel y solo para que el
                sistema funcione. No decidimos qué se junta ni para qué se usa.
                No son nuestros datos: son los del hotel, guardados en nuestra
                infraestructura.
              </Tarjeta>
            </div>
            <P>
              <strong>Qué significa en la práctica, de nuestro lado:</strong>
            </P>
            <Lista>
              <li>
                Usamos los datos de los huéspedes únicamente para hacer
                funcionar el sistema del hotel que los cargó. Nada más.
              </li>
              <li>
                No los vendemos, no los cedemos, no los usamos para publicidad,
                no armamos perfiles y no entrenamos modelos de inteligencia
                artificial con ellos. El chatbot de WhatsApp es una máquina de
                estados escrita a mano: no manda las conversaciones a ningún
                servicio de inteligencia artificial.
              </li>
              <li>
                No cruzamos datos entre hoteles. Cada alojamiento ve lo suyo y
                nada más (sección 7).
              </li>
              <li>
                Solo subcontratamos los proveedores listados en la sección 9. No
                metemos otros sin avisar.
              </li>
              <li>
                Si un huésped nos escribe a nosotros pidiendo ver, corregir o
                borrar sus datos, no lo podemos resolver solos: lo derivamos al
                hotel, que es quien decide, y lo ayudamos a hacerlo.{" "}
                <ADefinir>
                  en cuánto tiempo nos comprometemos a derivar ese pedido y a
                  asistir al hotel
                </ADefinir>
              </li>
              <li>
                La ley dice que, terminada la prestación, los datos tratados por
                el encargado deben destruirse salvo que haya autorización para
                conservarlos.{" "}
                <strong>Hoy no hay ningún borrado implementado.</strong> Es un
                hueco real y está detallado en la sección 11.
              </li>
            </Lista>
            <P>
              <strong>Qué significa en la práctica, del lado del hotel:</strong>
            </P>
            <Lista>
              <li>
                Tiene que informarles a sus huéspedes qué datos les pide y para
                qué, y contar con base legal para pedirlos (normalmente, que
                hagan falta para la reserva y la estadía).
              </li>
              <li>
                Decide a quién le da un usuario del sistema. Lo que ve cada uno,
                en cambio, no se configura: hay dos roles fijos —dueño y
                empleado— y el panel crea siempre empleados. Si el hotel necesita
                que alguien vea menos que un empleado, hoy el sistema no lo
                permite y la única forma de limitarlo es no darle usuario.
              </li>
              <li>
                Es quien atiende los pedidos de acceso, rectificación,
                actualización y supresión de sus huéspedes, y quien responde si
                no los atiende.
              </li>
              <li>
                Es responsable de lo que carga: si escribe en las observaciones
                de una reserva algo que no debería estar ahí, ese dato queda
                guardado. El sistema no controla el contenido de los campos de
                texto libre.
              </li>
              <li>
                <ADefinir>
                  si hace falta que el hotel inscriba su base de datos ante la
                  Agencia de Acceso a la Información Pública y si esta política
                  alcanza como contrato de tratamiento (art. 25) o hay que
                  firmar un anexo aparte con cada hotel
                </ADefinir>
              </li>
            </Lista>
          </Seccion>

          <Seccion id="datos-huespedes">
            <P>
              Esto es lo que el sistema guarda de una persona que se aloja o
              consulta. Está enumerado tabla por tabla para que se pueda
              verificar contra el código.
            </P>
            <P>
              Dos cosas de huéspedes quedan enumeradas más abajo, en la sección
              4, porque viven en tablas del sistema y no del hotel: la{" "}
              <strong>dirección IP</strong> de quien usa el buscador de
              disponibilidad o el formulario de reservas del sitio web (tabla{" "}
              <Ruta>limites_intentos</Ruta>, se borra al día siguiente) y
              cualquier dato de un huésped que el hotel escriba en un campo de
              texto libre de otra tabla, como el título de una actividad.
            </P>

            <Bloque
              titulo="Ficha del cliente"
              tabla="clientes"
              campos={[
                "Nombre",
                "DNI (puede quedar vacío)",
                "Celular",
                "Email (puede quedar vacío)",
                "Patente del auto (puede quedar vacía)",
                "Por qué canal entró: mostrador, sitio web o WhatsApp",
                "Fecha de alta",
              ]}
              uso={
                "Identificar al huésped, encontrarlo cuando vuelve, poder " +
                "contactarlo por su reserva y saber qué auto entró al " +
                "estacionamiento."
              }
            />

            <Bloque
              titulo="La reserva"
              tabla="reservas"
              campos={[
                "Nombre del huésped, tal como quedó registrado en la reserva",
                "Habitación asignada",
                "Fecha de entrada y de salida",
                "Cantidad de personas",
                "Si viene con mascota",
                "Observaciones: texto libre que escribe el hotel o que dicta el huésped",
                "Importe total, seña y forma de pago",
                "Estado (activa, completada, cancelada) y código de confirmación",
                "Si el check-out lo hizo el barrido automático, y cuándo",
              ]}
              uso={
                "Es el registro de la estadía: de ahí salen el calendario, la " +
                "disponibilidad, la caja del día y los informes."
              }
              nota={
                "Las observaciones son texto libre. Ahí puede terminar " +
                "cargada información sensible (una alergia, una condición de " +
                "salud, una movilidad reducida). El sistema no lo impide ni " +
                "lo detecta: el hotel decide qué escribe."
              }
            />

            <Bloque
              titulo="Consumos del restobar"
              tabla="pedidos, items_pedido"
              campos={[
                "Qué se consumió, cuánto y a qué precio",
                "A qué habitación se cargó (o si fue una venta a alguien de afuera)",
                "Forma de pago, estado del pedido y cuándo se pagó",
                "Qué usuario del hotel lo cargó",
              ]}
              uso={
                "Cobrar el consumo al hacer el check-out, descontar el stock " +
                "y saber quién cobró cada cosa cuando no cierra la caja."
              }
            />

            <Bloque
              titulo="Conversación del chatbot de WhatsApp"
              tabla="chat_sessions"
              campos={[
                "El número de WhatsApp desde el que escriben",
                "En qué paso de la conversación está",
                "Las fechas, la cantidad de personas y si hay mascota, según lo que dictó el huésped",
                "La habitación que se le cotizó",
                "El nombre y el DNI que el huésped dicta por chat",
                "El identificador del último mensaje procesado",
                "Si la conversación fue derivada a una persona del hotel",
              ]}
              uso={
                "Sostener la conversación de una reserva por WhatsApp de una " +
                "punta a la otra y no volver a preguntar lo que el huésped ya " +
                "dijo. El identificador del último mensaje evita que un " +
                "reintento cree dos reservas."
              }
              nota={
                "El texto de los mensajes NO se guarda: solo el estado de la " +
                "conversación y los datos de la lista. Los mensajes en sí " +
                "pasan por la herramienta que conecta con WhatsApp, que no es " +
                "parte de este sistema (ver la sección 9)."
              }
            />

            <Bloque
              titulo="Historial de cambios de una reserva"
              tabla="auditoria_reservas"
              campos={[
                "Qué se hizo: creada, editada, cancelada, check-out o pago",
                "Qué usuario del hotel lo hizo, o si vino del sitio web, del chatbot o de un proceso automático",
                "Qué campos cambiaron y qué valor tenían antes (puede incluir el nombre del huésped o importes)",
                "Cuándo",
              ]}
              uso={
                "Poder contestar 'perdí una reserva' o 'yo no cambié eso', " +
                "que es el reclamo más común de un hotel chico."
              }
            />
          </Seccion>

          <Seccion id="datos-hotel">
            <P>
              De esta parte el responsable somos nosotros: son los datos de la
              cuenta, los de la gente que la usa y el rastro que deja su trabajo
              en el sistema.
            </P>

            <Bloque
              titulo="El alojamiento"
              tabla="hoteles"
              campos={[
                "Nombre y su identificador en la URL",
                "Zona horaria, moneda y parámetros del negocio (recargo por mascota, porcentaje de seña, hora de check-out)",
                "Datos de cobro que el hotel le pasa a sus huéspedes: alias, CBU o CVU y titular de la cuenta",
                "Número de WhatsApp del alojamiento",
              ]}
              uso={
                "Configurar el sistema y que el chatbot pueda decirle al " +
                "huésped a dónde transferir la seña."
              }
            />

            <Bloque
              titulo="Los usuarios del hotel"
              tabla="usuarios"
              campos={[
                "Email (es con lo que se entra)",
                "Nombre",
                "Rol: dueño o empleado",
                "Si el usuario está activo",
                "La contraseña, guardada como hash bcrypt",
              ]}
              uso={
                "Dar acceso al panel y decidir qué puede ver cada uno. La " +
                "contraseña no se guarda nunca en texto plano: no la podemos " +
                "leer ni recuperar, solo se puede restablecer."
              }
            />

            <Bloque
              titulo="Claves y tokens"
              tabla="claves_api, tokens_password"
              campos={[
                "De las claves del chatbot: solo el hash, su nombre, cuándo se creó, cuándo se usó por última vez y si fue revocada",
                "De los enlaces para restablecer contraseña: solo el hash del token, cuándo vence y si ya se usó",
              ]}
              uso={
                "Autenticar al chatbot y permitir recuperar una contraseña. " +
                "Se guarda solo el hash: si esta información se filtrara, no " +
                "alcanzaría para entrar a ninguna cuenta."
              }
            />

            <Bloque
              titulo="Tareas del hotel"
              tabla="actividades"
              campos={[
                "Título y descripción: texto libre que escribe el hotel",
                "Estado, prioridad y fecha de vencimiento",
                "Qué usuario la creó y a qué usuario está asignada",
              ]}
              uso={
                "La lista de pendientes del alojamiento: quién tiene que hacer " +
                "qué y para cuándo."
              }
              nota={
                "El título y la descripción son texto libre y nadie los " +
                "controla: si ahí se escribe el nombre o el problema de un " +
                "huésped, ese dato queda guardado igual que en las " +
                "observaciones de una reserva."
              }
            />

            <Bloque
              titulo="Movimientos de stock"
              tabla="movimientos_stock"
              campos={[
                "Qué producto, qué tipo de movimiento y cuánto",
                "Qué usuario del hotel lo hizo y con qué pedido se relaciona",
                "Motivo: texto libre",
                "Cuándo",
              ]}
              uso={
                "Explicar por qué el stock quedó como quedó, y quién lo tocó, " +
                "cuando el inventario no cierra."
              }
            />

            <Bloque
              titulo="Intentos de acceso"
              tabla="limites_intentos"
              campos={[
                "La dirección IP desde la que se intentó entrar, registrarse, recuperar la contraseña o confirmar el enlace de recuperación",
                "El email con el que se intentó",
                "El identificador del usuario que intentó cambiar su propia contraseña, y el del hotel que pidió una clave del chatbot",
                "En el formulario de reservas del sitio web, el teléfono desde el que se reservó",
                "En el buscador de disponibilidad del sitio web, la dirección IP de quien consulta (o sea, la de un huésped que ni siquiera reservó)",
                "Cuántos intentos y desde cuándo",
              ]}
              uso={
                "Frenar la prueba masiva de contraseñas y el spam de reservas " +
                "falsas. Estas filas se borran solas: un proceso diario " +
                "elimina todo lo que tenga más de un día."
              }
            />

            <Bloque
              titulo="Suscripción y cobros"
              tabla="suscripciones, eventos_pago"
              campos={[
                "Estado de la suscripción y fechas (prueba, período pago, gracia, baja)",
                "Importe acordado y moneda",
                "El identificador de la suscripción en Mercado Pago",
                "Las notificaciones que manda Mercado Pago, guardadas tal como llegan: el cuerpo crudo, que es la prueba ante un pago discutido. Lo que Mercado Pago manda ahí son identificadores del cobro y de la suscripción; el contenido lo decide Mercado Pago, no nosotros",
                "El registro de los avisos por correo que se le mandaron al dueño",
              ]}
              uso={
                "Cobrar la suscripción, saber si el hotel puede escribir y " +
                "poder conciliar contra Mercado Pago cuando alguien dice 'yo " +
                "pagué'."
              }
            />

            <P>
              <strong>Cookies:</strong> el sistema usa una sola cookie propia,{" "}
              <Ruta>hs_sesion</Ruta>, que mantiene la sesión iniciada durante 12
              horas. Es <em>httpOnly</em> (el JavaScript de la página no la
              puede leer) y viaja cifrada en producción.{" "}
              <strong>
                No hay cookies de publicidad, de analítica ni de terceros.
              </strong>
            </P>
          </Seccion>

          <Seccion id="origen">
            <Lista>
              <li>
                <strong>Del mostrador:</strong> lo que carga el hotel en el
                panel.
              </li>
              <li>
                <strong>Del sitio web del hotel:</strong> el buscador de
                disponibilidad y el formulario de reservas. El huésped completa
                nombre, apellido, email, teléfono, fechas, cantidad de personas,
                si viene con mascota y comentarios.
              </li>
              <li>
                <strong>De WhatsApp:</strong> lo que el huésped le dicta al
                chatbot durante la conversación.
              </li>
            </Lista>
            <P>
              No compramos bases de datos, no importamos contactos de ningún
              lado y no enriquecemos los datos con fuentes externas.
            </P>
          </Seccion>

          <Seccion id="usos">
            <P>Los datos se usan para:</P>
            <Lista>
              <li>
                Prestar el servicio: reservas, disponibilidad, consumos, stock,
                gastos e informes del hotel que los cargó.
              </li>
              <li>
                Contactar a la gente del hotel por cosas del servicio. Los
                correos que el sistema manda hoy son exactamente cuatro: el
                enlace para restablecer la contraseña, el aviso de que a un
                usuario le cambiaron la contraseña, el aviso de que la prueba se
                termina (uno cuando falta una semana o menos y otro el día que
                se termina) y el aviso de que la cuenta pasó a modo consulta. Un
                cobro rebotado <strong>no</strong> genera correo: se ve en el
                panel y nada más.
              </li>
              <li>
                Cobrar la suscripción y poder conciliar un pago discutido.
              </li>
              <li>
                Encontrar y arreglar errores: cuando algo falla, se registra el
                error para poder repararlo.
              </li>
            </Lista>
            <P>Los datos no se usan para:</P>
            <Lista>
              <li>Publicidad, propia ni de terceros.</li>
              <li>Venderlos o cederlos a nadie.</li>
              <li>Cruzarlos entre hoteles distintos.</li>
              <li>Entrenar modelos de inteligencia artificial.</li>
            </Lista>
            <P>
              <strong>
                El sistema nunca le manda correos ni mensajes a los huéspedes.
              </strong>{" "}
              Todos los correos que salen van a la gente del hotel. Al huésped
              le habla el hotel, por sus propios medios, o el chatbot dentro de
              la conversación que él mismo empezó.
            </P>
          </Seccion>

          <Seccion id="aislamiento">
            <P>
              Cada alojamiento es un inquilino separado. La separación no
              depende de que las pantallas filtren bien: está en la base de
              datos.
            </P>
            <Lista>
              <li>
                Sobre las tablas donde están los datos de los huéspedes y del
                negocio —habitaciones, clientes, reservas, pedidos y sus ítems,
                gastos, actividades, stock y sus movimientos, conversaciones del
                chatbot e historial de cambios de las reservas— Postgres aplica{" "}
                <strong>Row Level Security</strong>: cada consulta solo puede ver
                las filas del hotel que está fijado en esa transacción, aunque la
                consulta se escriba mal.
              </li>
              <li>
                Encima de eso, la aplicación abre cada operación dentro de un
                envoltorio que fija ese hotel y se niega a ejecutar si la
                conexión usa un rol que pudiera saltear el aislamiento.
              </li>
              <li>
                Son dos capas independientes a propósito: si una falla, la otra
                sigue conteniendo.
              </li>
              <li>
                <strong>
                  Hay tablas que quedan afuera de esa primera capa, y conviene
                  decirlo:
                </strong>{" "}
                las de los alojamientos y sus usuarios, las claves del chatbot,
                los tokens de recuperación, los intentos de acceso y la
                suscripción con sus eventos de pago. Están afuera porque se
                consultan <em>antes</em> de saber quién llama —el login busca un
                email sin saber todavía a qué hotel pertenece—, así que ahí el
                aislamiento lo sostiene una sola capa: el filtro por hotel
                escrito en cada consulta de la aplicación. En esas tablas no hay
                datos de huéspedes; sí están el nombre, el email y el hash de
                contraseña de la gente del hotel.
              </li>
            </Lista>
          </Seccion>

          <Seccion id="quien-ve">
            <Lista>
              <li>
                <strong>El dueño</strong> del alojamiento ve todo lo de su
                alojamiento.
              </li>
              <li>
                <strong>Los usuarios de recepción</strong> ven lo que necesitan
                para atender: reservas y calendario, clientes, stock, tarifas,
                gastos y actividades, y cargan pedidos del restobar. No ven el
                listado de facturación del restobar, la analítica del negocio, la
                administración de usuarios, la configuración del hotel, las
                claves del chatbot ni la suscripción.
              </li>
              <li>
                <strong>Nosotros</strong>, para operar el servicio y resolver
                problemas, tenemos acceso técnico a la base de datos. Lo usamos
                para eso y nada más.{" "}
                <ADefinir>
                  quiénes concretamente tienen ese acceso, con qué credenciales,
                  si queda registro de cada acceso y bajo qué compromiso de
                  confidencialidad. Hoy no hay registro de accesos de lectura ni
                  un acuerdo firmado
                </ADefinir>
              </li>
              <li>
                <strong>Los proveedores</strong> de la sección 9, cada uno con
                la parte que le toca.
              </li>
              <li>
                <strong>Autoridades</strong>, si hay una orden judicial o un
                pedido legal válido.{" "}
                <ADefinir>
                  si nos comprometemos a avisarle al hotel cuando llegue un
                  pedido de ese tipo, salvo que la orden lo prohíba
                </ADefinir>
              </li>
            </Lista>
          </Seccion>

          <Seccion id="proveedores">
            <P>
              Estos son los proveedores que efectivamente intervienen. Bajo la
              ley 25.326 son subencargados: tratan datos para que nosotros
              podamos prestarle el servicio al hotel.
            </P>

            <Proveedor
              nombre="Neon"
              para="Aloja la base de datos."
              detalle={
                "Es donde vive todo lo enumerado en las secciones 3 y 4. La " +
                "conexión va cifrada."
              }
              ubicacion={
                <ADefinir>
                  en qué región está el proyecto de Neon. La configuración de
                  ejemplo del repositorio apunta a sa-east-1 (San Pablo), pero
                  hay que confirmarlo en el panel de Neon antes de publicarlo
                </ADefinir>
              }
            />

            <Proveedor
              nombre="Vercel"
              para="Corre la aplicación."
              detalle={
                "Cada pantalla y cada pedido al servidor pasan por ahí. " +
                "Vercel registra los pedidos para diagnóstico."
              }
              ubicacion={
                <>
                  La aplicación está configurada para ejecutarse en la región{" "}
                  <Ruta>gru1</Ruta> (San Pablo, Brasil).{" "}
                  <ADefinir>
                    cuánto tiempo conserva Vercel los registros de ejecución
                    según el plan contratado
                  </ADefinir>
                </>
              }
            />

            <Proveedor
              nombre="Resend"
              para="Manda los correos del sistema."
              detalle={
                "Recibe la dirección del destinatario y el contenido del " +
                "mensaje. Los correos del producto van a gente del hotel: " +
                "enlace para restablecer la contraseña, aviso de cambio de " +
                "contraseña y avisos de la suscripción. Nunca a los huéspedes. " +
                "Por el mismo proveedor sale además un aviso interno a quien " +
                "opera la plataforma cuando falla una tarea programada; ese " +
                "aviso lleva el nombre de la tarea y contadores, sin datos de " +
                "personas."
              }
              ubicacion={
                <ADefinir>dónde están alojados los servidores de Resend</ADefinir>
              }
            />

            <Proveedor
              nombre="Mercado Pago"
              para="Procesa el cobro de la suscripción."
              detalle={
                "Recibe el email del dueño que se suscribe, el identificador " +
                "del alojamiento como referencia y el importe. Los datos de " +
                "la tarjeta se cargan en el sitio de Mercado Pago y nunca " +
                "pasan por nuestro servidor. No recibe ningún dato de los " +
                "huéspedes."
              }
              ubicacion={
                <ADefinir>
                  qué entidad de Mercado Pago es la contraparte y bajo qué
                  condiciones trata los datos
                </ADefinir>
              }
            />

            <Proveedor
              nombre="Servicio de monitoreo de errores (Sentry)"
              para="Recibe el detalle de los errores del servidor."
              detalle={
                "Se le manda el mensaje del error, el rastro de dónde ocurrió, " +
                "la ruta, el método y el identificador del hotel afectado. Las " +
                "etiquetas no llevan datos personales a propósito, pero el " +
                "mensaje de un error inesperado podría llegar a incluir algún " +
                "dato si viene de la base."
              }
              ubicacion={
                <ADefinir>
                  si el monitoreo está activo en producción, con qué cuenta y en
                  qué región se guardan los eventos. Además: revisar y filtrar
                  los mensajes de error para que no arrastren datos personales
                </ADefinir>
              }
            />

            <Proveedor
              nombre="Google Fonts"
              para="Sirve la tipografía de los iconos del panel."
              detalle={
                "El navegador de quien abre el sistema le pide esa hoja de " +
                "estilos a Google, que en ese pedido recibe su dirección IP y " +
                "su navegador. El pedido está en la plantilla común de todas " +
                "las páginas, así que pasa igual en la página pública, en esta " +
                "misma política y en los términos: también la IP de alguien " +
                "que solo está leyendo. La tipografía principal sí está " +
                "alojada en nuestro servidor y no genera ningún pedido a " +
                "terceros."
              }
              ubicacion={
                <>
                  Google sirve esos archivos desde su propia red, fuera de
                  nuestro control, y la contraparte y el país dependen de esa
                  red.{" "}
                  <ADefinir>
                    qué entidad de Google es la contraparte y bajo qué
                    condiciones, o si directamente se alojan los iconos en
                    nuestro servidor y este proveedor desaparece de la lista. Es
                    un cambio de una línea en el layout
                  </ADefinir>
                </>
              }
            />

            <Proveedor
              nombre="La conexión con WhatsApp"
              para="Recibe y manda los mensajes del chatbot."
              detalle={
                "Los mensajes del huésped pasan por WhatsApp y por la " +
                "herramienta de automatización que los reenvía a nuestro " +
                "sistema. Esa herramienta NO es parte de este servicio: " +
                "nosotros recibimos el mensaje ya entregado y devolvemos el " +
                "texto de la respuesta."
              }
              ubicacion={
                <ADefinir>
                  quién contrata y opera esa herramienta (n8n / Evolution API),
                  dónde corre, qué guarda de las conversaciones y por cuánto
                  tiempo. Si la contrata el hotel, es un proveedor suyo y no
                  nuestro: hay que dejarlo dicho
                </ADefinir>
              }
            />

            <P>
              <strong>Transferencias internacionales:</strong>{" "}
              <ADefinir>
                si los datos salen de Argentina y con qué figura legal se
                amparan esas transferencias (art. 12 de la ley 25.326). Depende
                de las ubicaciones que queden confirmadas arriba
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="seguridad">
            <P>Lo que hay hoy, verificable en el código:</P>
            <Lista>
              <li>
                Las contraseñas se guardan con bcrypt. No se pueden leer, ni
                siquiera desde adentro.
              </li>
              <li>
                La sesión viaja en una cookie <em>httpOnly</em> y firmada, que
                dura 12 horas y en producción solo viaja por conexión cifrada.
              </li>
              <li>
                Aislamiento entre hoteles en dos capas independientes (sección
                7).
              </li>
              <li>
                De las claves del chatbot y de los enlaces de recuperación se
                guarda solo el hash.
              </li>
              <li>
                Hay límite de intentos en el ingreso, el registro, la
                recuperación de contraseña, el cambio de contraseña, la emisión
                de claves y el formulario de reservas del sitio web.
              </li>
              <li>
                Las notificaciones de Mercado Pago se verifican con firma: si no
                se puede verificar quién las mandó, no se procesan.
              </li>
              <li>
                La conexión con la base de datos va cifrada, y la aplicación se
                conecta con un rol que no puede saltear el aislamiento.
              </li>
              <li>Los datos de tarjeta no pasan por nuestro servidor.</li>
            </Lista>
            <P>
              <strong>Lo que hoy no hay</strong>, dicho para que nadie asuma lo
              contrario:
            </P>
            <Lista>
              <li>Segundo factor de autenticación.</li>
              <li>
                Cifrado adicional de campos sensibles dentro de la base (el DNI
                y el teléfono se guardan tal cual).
              </li>
              <li>
                Registro de quién consultó qué. Se audita lo que se{" "}
                <em>modifica</em> en las reservas, no lo que se mira.
              </li>
              <li>
                <ADefinir>
                  política de copias de seguridad y prueba de restauración (ver
                  también los términos, sección 10)
                </ADefinir>
              </li>
            </Lista>
          </Seccion>

          <Seccion id="retencion">
            <P>
              <strong>Lo que efectivamente pasa hoy:</strong>
            </P>
            <Lista>
              <li>
                Los datos se conservan{" "}
                <strong>mientras la cuenta del alojamiento exista</strong>. No
                hay borrado automático por antigüedad: una reserva de hace tres
                años sigue guardada.
              </li>
              <li>
                Los registros de intentos de acceso —con IP, email y teléfono—
                se borran solos: un proceso diario elimina todo lo que tenga más
                de un día.
              </li>
              <li>
                Dentro del panel, un cliente se puede eliminar solo si no tiene
                ninguna reserva asociada; si tiene, el sistema no lo deja, para
                no dejar el historial de facturación sin nombre.
              </li>
              <li>
                Una reserva no se borra: se cancela. Queda en el historial con
                el nombre del huésped.
              </li>
              <li>
                Falta de pago, suspensión y baja de la suscripción{" "}
                <strong>no borran nada</strong>.
              </li>
            </Lista>
            <P>
              <strong>El hueco, dicho claro:</strong> hoy no existe una política
              de retención ni una forma de dar de baja una cuenta con borrado de
              sus datos. No hay pantalla, no hay endpoint y no hay proceso. Si
              un hotel se va y pide que borremos todo, eso hoy se resolvería a
              mano.
            </P>
            <P>
              <ADefinir>
                la política de retención completa: cuánto se conserva cada tipo
                de dato después de que termina la relación con el alojamiento,
                qué se guarda igual por obligación contable o fiscal y por
                cuánto, cómo se pide el borrado, en qué plazo se hace y si antes
                se entrega una copia de los datos. Hace falta escribirla{" "}
                <strong>y además implementarla</strong>: es la deuda más grande
                de este documento
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="derechos">
            <P>
              Toda persona tiene derecho a saber qué datos suyos hay, a pedir
              que se corrijan o actualicen si están mal, y a pedir que se
              supriman cuando corresponde. A quién se le pide depende de quién
              sea el responsable.
            </P>
            <P>
              <strong>Si sos huésped de un alojamiento:</strong> el pedido va{" "}
              <strong>al alojamiento</strong>, no a nosotros. Es quien decidió
              qué datos tuyos guardar y quien puede resolverlo. Si nos escribís
              a nosotros, derivamos el pedido a ese alojamiento y lo asistimos,
              pero no podemos borrar ni modificar datos de su base por nuestra
              cuenta.
            </P>
            <P>
              Qué puede hacer el hotel hoy, desde el sistema, para atender uno de
              esos pedidos:
            </P>
            <Lista>
              <li>
                <strong>Ver y entregar los datos:</strong> la ficha del cliente y
                sus reservas se consultan en el panel, y las pantallas de
                reservas, pedidos e informes exportan a CSV.
              </li>
              <li>
                <strong>Corregir:</strong> los datos del cliente y de la reserva
                se editan.
              </li>
              <li>
                <strong>Suprimir:</strong> un cliente sin reservas se puede
                eliminar. Uno que ya tiene reservas, no —el sistema lo bloquea
                para no romper el historial—.{" "}
                <ADefinir>
                  cómo se resuelve un pedido de supresión de un huésped que ya
                  tuvo estadías: qué exige conservar la normativa fiscal y de
                  registro de pasajeros, y qué se puede anonimizar. Hoy el
                  sistema no ofrece ninguna forma de anonimizar una reserva
                </ADefinir>
              </li>
            </Lista>
            <P>
              <strong>Si sos usuario del sistema</strong> (dueño o empleado de un
              alojamiento): sobre tus propios datos de cuenta el responsable
              somos nosotros. Escribinos a <Mail /> y lo resolvemos.{" "}
              <ADefinir>
                confirmar plazos y su cita: la ley prevé diez días corridos para
                contestar un pedido de acceso (art. 14) y cinco días hábiles para
                rectificar o suprimir (art. 16). El abogado tiene que confirmar
                los plazos, la gratuidad y cada cuánto se puede volver a pedir
              </ADefinir>
            </P>
            <P>
              La autoridad de control en Argentina es la{" "}
              <strong>Agencia de Acceso a la Información Pública</strong>, ante
              la que se puede reclamar si un pedido no se atiende.{" "}
              <ADefinir>
                si corresponde incluir el texto exacto de la leyenda
                reglamentaria de la autoridad de control y en qué términos
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="incidentes">
            <P>
              Si detectamos un acceso indebido o una filtración que afecte datos
              de un alojamiento, se lo avisamos con lo que sepamos: qué pasó,
              qué datos estuvieron involucrados y qué hicimos.
            </P>
            <P>
              <ADefinir>
                en cuánto tiempo nos comprometemos a avisar, por qué medio, qué
                le corresponde notificar al hotel como responsable, y ante qué
                organismo. Hoy no existe un procedimiento escrito de respuesta a
                incidentes: hay reporte automático de errores y logs, nada más
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="cambios">
            <P>
              Si esta política cambia, se actualiza la fecha de arriba. Cuando el
              cambio afecte de verdad cómo se tratan los datos, se lo avisamos
              por correo al dueño de cada alojamiento.
            </P>
            <P>
              <ADefinir>
                con cuánta anticipación se avisa y si se conservan las versiones
                anteriores de esta política. Hoy no se guarda ninguna
              </ADefinir>
            </P>
          </Seccion>

          <Seccion id="contacto">
            <P>
              Por cualquier cosa relacionada con datos personales —tuyos o de un
              huésped—: <Mail />.
            </P>
            <P>
              Si el pedido es de un huésped, contanos de qué alojamiento se
              trata: lo derivamos a quien tiene que resolverlo.
            </P>
            <P>
              Las condiciones del servicio están en los{" "}
              <Link
                href="/terminos"
                className="font-semibold text-primary-container hover:text-primary transition-colors"
              >
                términos y condiciones
              </Link>
              .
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
            Borrador pendiente de revisión legal. Todavía no es una política
            vigente.
          </p>
          <p>
            El inventario de datos de esta página sale del esquema real de la
            base: describe lo que el sistema guarda hoy. Lo que falta decidir
            está marcado así:{" "}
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

function Lista({ children }: { children: React.ReactNode }) {
  return (
    <ul className="space-y-2.5 text-on-surface-variant leading-relaxed pl-5 list-disc marker:text-outline">
      {children}
    </ul>
  );
}

/** Las dos mitades del reparto de roles, una al lado de la otra. */
function Tarjeta({
  titulo,
  children,
}: {
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
      <h3 className="font-bold text-on-surface mb-2">{titulo}</h3>
      <p className="text-sm text-on-surface-variant leading-relaxed">
        {children}
      </p>
    </div>
  );
}

/**
 * Un grupo de datos del inventario.
 *
 * `tabla` es el nombre real en la base a propósito: es lo que permite que
 * cualquiera —el abogado con ayuda, o quien programe esto en dos años— vaya a
 * schema.ts y verifique que la lista está completa.
 */
function Bloque({
  titulo,
  tabla,
  campos,
  uso,
  nota,
}: {
  titulo: string;
  tabla: string;
  campos: string[];
  uso: string;
  nota?: string;
}) {
  return (
    <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3">
        <h3 className="font-bold text-on-surface">{titulo}</h3>
        <Ruta>{tabla}</Ruta>
      </div>

      <ul className="space-y-1.5 text-sm text-on-surface-variant leading-relaxed pl-5 list-disc marker:text-outline">
        {campos.map((campo) => (
          <li key={campo}>{campo}</li>
        ))}
      </ul>

      <p className="mt-4 text-sm text-on-surface-variant leading-relaxed">
        <span className="font-semibold text-on-surface">Para qué: </span>
        {uso}
      </p>

      {nota && (
        <p className="mt-3 text-sm leading-relaxed text-amber-950 bg-amber-50 border border-amber-200 rounded-xl p-3">
          {nota}
        </p>
      )}
    </div>
  );
}

function Proveedor({
  nombre,
  para,
  detalle,
  ubicacion,
}: {
  nombre: string;
  para: string;
  detalle: string;
  ubicacion: React.ReactNode;
}) {
  return (
    <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 sm:p-6">
      <h3 className="font-bold text-on-surface mb-1">{nombre}</h3>
      <p className="text-sm font-medium text-on-surface-variant mb-2">{para}</p>
      <p className="text-sm text-on-surface-variant leading-relaxed">
        {detalle}
      </p>
      <p className="mt-3 text-sm text-on-surface-variant leading-relaxed">
        <span className="font-semibold text-on-surface">Dónde: </span>
        {ubicacion}
      </p>
    </div>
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
