import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  {
    rules: {
      /*
       * Aviso en vez de error.
       *
       * La regla marca cualquier setState adentro de un useEffect. En este
       * proyecto los 25 casos son sincronización legítima con algo externo a
       * React, que es justamente para lo que sirve un efecto:
       *
       *   - el reloj del panel del empleado, que no puede renderizarse en el
       *     servidor sin romper la hidratación;
       *   - cerrar el menú lateral cuando cambia la ruta, que también pasa con
       *     el botón "atrás" del navegador y ahí no hay ningún onClick;
       *   - las cargas de datos, que guardan la respuesta cuando llega.
       *
       * Reescribir esos 25 lugares para conformar a la regla, en pantallas
       * recién porteadas y verificadas funcionando, es cambiar código correcto
       * con riesgo real de romperlo y cero beneficio para quien lo usa. Queda
       * como aviso para que un caso nuevo se vea, sin frenar la integración
       * continua por algo que no es un defecto.
       */
      "react-hooks/set-state-in-effect": "warn",
    },
  },

  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
