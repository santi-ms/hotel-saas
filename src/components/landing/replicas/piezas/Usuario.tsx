import { ShieldCheck, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/*
 * Pieza suelta para la landing: dos personas con cuenta, tal como las lista la
 * tabla "Personas con cuenta" de src/app/(panel)/usuarios/page.tsx (la
 * cabecera está en las líneas 620–638; la fila de cada usuario, en 646–754).
 *
 * NO ES UNA ILUSTRACIÓN DE LA TABLA: ES LA TABLA. El `<table>`, la cabecera,
 * cada `<td>` y la insignia de rol están copiados tal cual de la página
 * —mismos wrappers, mismas clases, mismos iconos de lucide, mismos textos: el
 * rol se llama "Dueño" y "Empleado" porque así los etiqueta ESTILO_ROL— y lo
 * único que cambia es que las personas son constantes en vez de venir de
 * GET /api/usuarios. Si la página real cambia de aspecto, esto tiene que
 * cambiar con ella.
 *
 * POR QUÉ DOS COLUMNAS Y NO CINCO. La tabla real tiene Persona, Rol, Estado,
 * Alta y Acciones, y con el `px-6` de cada celda mide unos 870px. Esta pieza
 * vive en 268px, y lo que hace que una fila se reconozca como "un usuario del
 * sistema" son las dos primeras: la persona (el circulito verde, el nombre y
 * el email con el que entra) y su rol. Quedan afuera Estado, Alta y las tres
 * acciones (editar, contraseña nueva, sacar el acceso), y con ellas el
 * `<section>` con el título, el buscador y el filtro, el skeleton, el estado
 * vacío, el cartel de error y los cuatro diálogos. Nada de eso se ve cuando
 * el dueño entra y mira quién tiene cuenta.
 *
 * Aun con dos columnas la tabla es más ancha que 268px: el email más largo,
 * en 12px, ya mide unos 180, y a eso se le suman el circulito, los 24px de
 * padding a cada lado y la columna del rol. El `overflow-x-auto` que la
 * envuelve es el mismo de la página, y hace acá lo mismo que hace en un
 * celular: la tabla no se deforma, se desplaza.
 *
 * Es un server component a propósito: sin hooks, sin fetch, sin handlers. El
 * `hover:` de la fila queda porque es parte de cómo se ve la tabla; no hace
 * nada, igual que en la página cuando no se le pasa el mouse por encima.
 *
 * Sin prefijos responsive que convertir: la tabla no tiene ninguno.
 */

/* ─────────── DATOS DE EJEMPLO ─────────── */

/*
 * El mismo hotel de toda la landing. La página ordena los dueños arriba y,
 * dentro de cada grupo, por antigüedad, así que Santiago va primero. La cuenta
 * con la que se entró lleva "(vos)" al lado del nombre: la réplica muestra el
 * panel como lo ve el dueño, igual que el marco que la aloja, así que el
 * "(vos)" es de Santiago.
 *
 * Las dos tienen acceso: es lo que decide que el circulito de la persona sea
 * verde y no gris.
 */

type Rol = "dueño" | "empleado";

type UsuarioEjemplo = {
  id: string;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  /** Si es la cuenta con la que se entró al sistema. */
  soyYo: boolean;
};

const USUARIOS: UsuarioEjemplo[] = [
  {
    id: "santiago",
    nombre: "Santiago Molina",
    email: "santiago@hotellosalamos.com.ar",
    rol: "dueño",
    activo: true,
    soyYo: true,
  },
  {
    id: "lucia",
    nombre: "Lucía Ferreyra",
    email: "lucia@hotellosalamos.com.ar",
    rol: "empleado",
    activo: true,
    soyYo: false,
  },
];

/* ─────────── INSIGNIA DE ROL (page.tsx, líneas 114–128 y 156–166) ─────────── */

const ESTILO_ROL: Record<
  Rol,
  { etiqueta: string; icono: LucideIcon; clases: string }
> = {
  "dueño": {
    etiqueta: "Dueño",
    icono: ShieldCheck,
    clases: "bg-amber-50 text-amber-700 border-amber-200",
  },
  empleado: {
    etiqueta: "Empleado",
    icono: User,
    clases: "bg-blue-50 text-blue-700 border-blue-200",
  },
};

function InsigniaRol({ rol }: { rol: Rol }) {
  const { etiqueta, icono: Icono, clases } = ESTILO_ROL[rol];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-xs font-medium ${clases}`}
    >
      <Icono className="w-3.5 h-3.5" aria-hidden="true" />
      {etiqueta}
    </span>
  );
}

/* ─────────── PIEZA ─────────── */

export function PiezaUsuario() {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="bg-slate-50">
          <tr>
            <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
              Persona
            </th>
            <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
              Rol
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {USUARIOS.map((usuario) => (
            <tr
              key={usuario.id}
              className="hover:bg-slate-50 transition-colors duration-200"
            >
              <td className="px-6 py-4">
                <div className="flex items-center gap-2">
                  <div
                    className={`p-2 rounded-full shrink-0 ${
                      usuario.activo ? "bg-green-100" : "bg-slate-100"
                    }`}
                  >
                    <User
                      className={`w-4 h-4 ${
                        usuario.activo ? "text-green-600" : "text-slate-400"
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 flex items-center gap-2">
                      {/*
                        La página le pone `italic text-slate-400` al nombre
                        sólo cuando la cuenta no tiene ninguno cargado y
                        muestra "Sin nombre". Acá las dos lo tienen.
                      */}
                      <span>{usuario.nombre}</span>
                      {usuario.soyYo && (
                        <span className="text-xs font-normal text-slate-500">
                          (vos)
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {usuario.email}
                    </p>
                  </div>
                </div>
              </td>

              <td className="px-6 py-4">
                <InsigniaRol rol={usuario.rol} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
