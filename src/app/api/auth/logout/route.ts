import { cerrarSesion } from "@/lib/auth";
import { rutaPublica } from "@/lib/api";

export const POST = rutaPublica(async () => {
  await cerrarSesion();
  return { ok: true };
});
