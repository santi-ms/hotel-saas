import { NextResponse } from "next/server";

/**
 * Health check. Lo usa Vercel y cualquier monitor externo. No toca la base a
 * propósito: si Neon está caído queremos que el deploy siga reportando que la
 * app está viva, y que el problema se vea en los logs de las rutas reales.
 */
export function GET() {
  return NextResponse.json({
    ok: true,
    servicio: "hotel-saas",
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    hora: new Date().toISOString(),
  });
}
