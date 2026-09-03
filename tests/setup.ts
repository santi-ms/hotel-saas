import { config } from "dotenv";

/*
 * Los tests corren contra DATABASE_URL_TEST, nunca contra DATABASE_URL: crean
 * y borran hoteles, y un error de configuración no puede terminar borrando
 * datos de clientes. En Neon lo natural es un branch aparte.
 */
config({ path: ".env.local" });

if (process.env.DATABASE_URL_TEST) {
  process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
} else {
  delete process.env.DATABASE_URL;
}

process.env.AUTH_SECRET ??= "secreto-solo-para-tests-no-usar-en-produccion-0123456789";
