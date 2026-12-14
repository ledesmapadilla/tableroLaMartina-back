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
 * token creado en vercel.com › Account Settings › Tokens. Sin el token
 * responde 503 { sinToken: true }. VERCEL_TEAM_ID cambia la cuenta.
 *
 * Active CPU (4 horas) no sale por esta API: se mira en Settings › Usage.
 *
 * → { desde, hasta, actualizado, recursos: [{ id, nombre, usado, limite, unidad }] }
 */

const TEAM_ID = process.env.VERCEL_TEAM_ID || "team_tARSQiVbxvV1G9C5kpqOEg1G";
const DIAS = 30;

// Los del plan Hobby (vercel.com/docs/plans/hobby, 14/12/2026).
const LIMITES = {
  pedidos: 1_000_000,
  transferencia: 100, // GB
  invocaciones: 1_000_000,
  memoria: 360, // GB-hora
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
    if (!token) return res.status(503).json({ sinToken: true, error: "Falta VERCEL_TOKEN en el back" });
    if (guardado && Date.now() - guardado.en < UNA_HORA) return res.json(guardado.datos);

    const hasta = new Date();
    const desde = new Date(hasta.getTime() - DIAS * 24 * 60 * 60 * 1000);
    const url =
      `https://api.vercel.com/v2/usage?teamId=${TEAM_ID}&type=requests` +
      `&from=${desde.toISOString()}&to=${hasta.toISOString()}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const cuerpo = await r.json().catch(() => ({}));
    if (!r.ok) {
      return res.status(502).json({ error: `Vercel respondió ${r.status}: ${cuerpo?.error?.message || "sin detalle"}` });
    }

    const datos = {
      desde: desde.toISOString(),
      hasta: hasta.toISOString(),
      actualizado: cuerpo.lastUpdate ?? null,
      recursos: resumirUso(Array.isArray(cuerpo.data) ? cuerpo.data : []),
    };
    guardado = { en: Date.now(), datos };
    res.json(datos);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
