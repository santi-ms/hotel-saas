import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ProveedorToast } from "@/components/Toast";
import { MARCA } from "@/lib/marca";
import "./globals.css";
/*
 * Inter viene por next/font en vez de por un <link> a Google Fonts como en el
 * original: se auto-hospeda en el build, así que no hay request a un tercero ni
 * el parpadeo de texto sin estilo mientras baja la fuente.
 */
const inter = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: MARCA,
  description: "Reservas, pedidos, stock y finanzas para alojamientos",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className={`${inter.variable} h-full`}>
      <head>
        {/*
         * Material Symbols para los iconos de la navegación. next/font no
         * sirve acá porque son ligaduras y necesitan el eje de variación
         * completo. `display=block` evita que se vean los nombres de los
         * iconos en texto plano mientras carga la fuente.
         */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
        />
      </head>
      {/*
       * ProveedorToast va acá, en el layout raíz y por fuera del grupo (panel),
       * porque el login también tiene que poder mostrar mensajes: es el mismo
       * lugar que ocupaba <ToastProvider> alrededor de <App/> en el main.jsx
       * del original. Sin él, useToast() lanza "useToast debe usarse dentro de
       * ProveedorToast" y las doce pantallas que lo llaman no llegan a pintar.
       *
       * Es un componente de cliente, pero envolver a `children` desde un layout
       * de servidor no los convierte en cliente: viajan ya renderizados y se
       * insertan como hijos.
       */}
      <body className="min-h-full">
        <ProveedorToast>{children}</ProveedorToast>
      </body>
    </html>
  );
}
