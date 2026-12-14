/**
 * GET /api/dashboard/vercel (14/12/2026): lo consumido en Vercel en los
 * últimos 30 días contra los límites del plan gratis (Hobby), para la tarjeta
 * chica de la página principal. Solo el superadmin (como todo /dashboard).
 *
 * El plan gratis no tiene mes de facturación: los límites se miden sobre los
 * últimos 30 días corridos, y si uno se pasa esa función se pausa hasta que
 * se cumplan 30 días.
 *
 * Lee la API de uso de Vercel (/v2/usage?type=requests) con VERCEL_TOKEN, un
 * token creado en vercel.com › Account Settings › Tokens. Sin el token, o si
 * Vercel falla, viene errorVercel y la base igual. VERCEL_TEAM_ID cambia la cuenta.
 *
 * Active CPU (4 horas) no sale por esta API: se mira en Settings › Usage.
 *
 * También el tamaño de la base del Tablero (desde el mismo día), contra los
 * 512 MB del plan gratis de MongoDB Atlas (M0). Ese límite es de todo el
 * cluster, compartido con las bases de Lepa, Mush y las agendas, que el
 * usuario del Tablero no puede leer: es solo la parte del Tablero. Se cuentan
 * los datos sin comprimir más los índices, lo más grande de las dos cuentas.
 *
 * → { desde, hasta, actualizado, recursos: [{ id, nombre, usado, limite, unidad }],
 *     base: { nombre, usado, limite, unidad } }
 */
import mongoose from "mongoose";

const TEAM_ID = process.env.VERCEL_TEAM_ID || "team_tARSQiVbxvV1G9C5kpqOEg1G";
const DIAS = 30;

// Los del plan Hobby (vercel.com/docs/plans/hobby, 14/12/2026).
const LIMITES = {
  pedidos: 1_000_000,
  transferencia: 100, // GB
  invocaciones: 1_000_000,
  memoria: 360, // GB-hora
};
const LIMITE_BASE_MB = 512;

// El tamaño de la base del Tablero, en MB. Null si no se pudo leer.
const tamanioBase = async () => {
  try {
    const s = await mongoose.connection.db.stats();
    return { nombre: "Base del Tablero", usado: (s.dataSize + s.indexSize) / 1e6, limite: LIMITE_BASE_MB, unidad: "MB" };
  } catch {
    return null;
  }
};

// Vercel actualiza el uso cada tanto: se guarda una hora para no consultarlo
// en cada visita a la página principal.
const UNA_HORA = 60 * 60 * 1000;
let guardado = null;

// La suma de los días de /v2/usage, como la muestra la tarjeta.
export const resumirUso = (dias) => {
  const suma = (campo) => dias.reduce((t, d) => t + (Number(d[campo]) || 0), 0);
  return [
    { id: "pedidos", nombre: "Pedidos", usado: suma("request_hit_count") + suma("request_miss_count"), limite: LIMITES.pedidos, unidad: "" },
    {
      id: "transferencia",
      nombre: "Transferencia",
      usado: (suma("bandwidth_outgoing_bytes") + suma("bandwidth_incoming_bytes")) / 1e9,
      limite: LIMITES.transferencia,
      unidad: "GB",
    },
    {
      id: "invocaciones",
      nombre: "Llamadas al back",
      usado:
        suma("function_invocation_successful_count") +
        suma("function_invocation_error_count") +
        suma("function_invocation_timeout_count"),
      limite: LIMITES.invocaciones,
      unidad: "",
    },
    {
      id: "memoria",
      nombre: "Memoria",
      usado:
        suma("function_execution_successful_gb_hours") +
        suma("function_execution_error_gb_hours") +
        suma("function_execution_timeout_gb_hours"),
      limite: LIMITES.memoria,
      unidad: "GB-h",
    },
  ];
};

export const usoVercel = async (req, res) => {
  try {
    const token = process.env.VERCEL_TOKEN;
    if (guardado && Date.now() - guardado.en < UNA_HORA) return res.json(guardado.datos);

    const hasta = new Date();
    const desde = new Date(hasta.getTime() - DIAS * 24 * 60 * 60 * 1000);
    const url =
      `https://api.vercel.com/v2/usage?teamId=${TEAM_ID}&type=requests` +
      `&from=${desde.toISOString()}&to=${hasta.toISOString()}`;
    // Lo de Vercel y la base, juntos. Si Vercel falla la base se muestra igual.
    const [vercel, base] = await Promise.all([
      token
        ? fetch(url, { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => ({
            ok: r.ok,
            status: r.status,
            cuerpo: await r.json().catch(() => ({})),
          }))
        : { ok: false, sinToken: true },
      tamanioBase(),
    ]);

    const datos = {
      desde: desde.toISOString(),
      hasta: hasta.toISOString(),
      actualizado: vercel.cuerpo?.lastUpdate ?? null,
      recursos: vercel.ok ? resumirUso(Array.isArray(vercel.cuerpo.data) ? vercel.cuerpo.data : []) : [],
      ...(!vercel.ok && {
        errorVercel: vercel.sinToken
          ? "Falta VERCEL_TOKEN en el back"
          : `Vercel respondió ${vercel.status}: ${vercel.cuerpo?.error?.message || "sin detalle"}`,
      }),
      base,
    };
    // Con error no se guarda: se vuelve a intentar en la próxima visita.
    if (vercel.ok) guardado = { en: Date.now(), datos };
    res.json(datos);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
