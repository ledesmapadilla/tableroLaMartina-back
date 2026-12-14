import RegistroCambio from "../models/RegistroCambio.js";
import { contexto } from "../services/historial.js";

const ACCION = { POST: "alta", PUT: "cambio", PATCH: "cambio", DELETE: "baja" };
const respuestaDe = (cuerpo) => {
  try {
    return (typeof cuerpo === "string" ? JSON.parse(cuerpo) : cuerpo) || {};
  } catch {
    return {};
  }
};

/**
 * El registro de cambios (25/10/2026): quién hizo qué y cuándo.
 *
 * Anota cada alta, cambio o baja que llega a la API y se guarda, y cada
 * intento de entrar (el login, con el usuario que se escribió). Las lecturas
 * no se anotan. Cada renglón dice qué documentos tocó y, en un cambio, qué
 * campos (services/historial.js).
 *
 * Desde el 14/12/2026, para que pese menos: sin lo que se mandó, el error, la
 * IP, el método ni el estado (solo se veían en el detalle, que se sacó), y lo
 * que no se pudo guardar no se anota. Del login sí queda el intento fallido.
 *
 * El renglón se guarda antes de mandar la respuesta: en Vercel lo que queda
 * corriendo después de responder se puede perder. Si guardarlo falla, la
 * respuesta sale igual.
 */
export const registrarCambios = (req, res, next) => {
  const accion = ACCION[req.method];
  // La ruta de las vistas de pantalla ya no anota nada (14/12/2026).
  if (!accion || req.originalUrl.startsWith("/api/registro/vista")) return next();

  const registro = { cambios: [] };
  const enviar = res.send.bind(res);
  let anotado = false;
  res.send = (cuerpo) => {
    if (anotado) return enviar(cuerpo);
    anotado = true;
    const ruta = req.originalUrl.split("?")[0];
    const esLogin = ruta.startsWith("/api/auth/login");
    const ok = res.statusCode < 400;
    // Lo que no se guardó no se anota; sí se espera al anti-duplicado.
    if (!ok && !esLogin) {
      Promise.resolve(res.locals.anotarAntes).finally(() => enviar(cuerpo));
      return res;
    }
    // En el login todavía no hay sesión: el nombre y el rol salen de la
    // respuesta (el token no se guarda).
    const quien = esLogin ? (ok ? respuestaDe(cuerpo) : {}) : req.usuario || {};
    const renglon = RegistroCambio.create({
      fecha: new Date(),
      usuario: esLogin ? String(req.body?.usuario || "") : quien.usuario || "",
      nombre: quien.nombre || "",
      rol: quien.rol || "",
      accion: esLogin ? "login" : accion,
      seccion: ruta.replace(/^\/api\/?/, "").split("/")[0],
      ruta,
      // Solo en el login: si entró o fue un intento con la contraseña mal.
      ...(esLogin && { ok }),
      ...(registro.cambios.length && { cambios: registro.cambios }),
    }).catch((error) => console.error("No se pudo anotar en el registro de cambios:", error.message));
    // Junto con lo que anota el anti-duplicado (unaVez.js), a la vez y no uno
    // después del otro (06/11/2026). La respuesta sale cuando están los dos.
    Promise.all([renglon, res.locals.anotarAntes]).finally(() => enviar(cuerpo));
    return res;
  };
  contexto.run(registro, next);
};
