import BerdinaPedido from "../models/BerdinaPedido.js";
import SanPabloPedido from "../models/SanPabloPedido.js";
import OC from "../models/OC.js";

/**
 * La parte de Compras del Dashboard (10/12/2026), con los pedidos de Berdina
 * y de San Pablo juntos.
 *
 * Las tres tarjetas cuentan pedidos (no ítems):
 *  - pedidos: todos los pedidos hechos.
 *  - cerrados: los hechos menos los que esperan análisis o la OP.
 *  - analisis: los que tienen algún ítem esperando al analista ("Para
 *    analisis", "En analisis" o "Para revision", que es cuando Gerencia lo
 *    devuelve).
 *  - op: los que tienen algún ítem esperando la orden de pago ("Para hacer
 *    OP" o "Pedido") y ninguno esperando análisis.
 *
 * Cada pedido está en una sola de las tres: hechos = cerrados + análisis +
 * OP. Uno que espera las dos cosas cuenta en análisis, la etapa anterior.
 *
 * Debajo de cada tarjeta, una barrita con los días promedio (10/12/2026):
 *  - circuito (Pedidos): desde que se pide un ítem hasta que se retira, con
 *    los ítems ya retirados.
 *  - analisis y op: lo que pasa un ítem en esa etapa.
 *
 * Los días por etapa: cuántos días pasa en promedio un ítem en cada etapa del circuito,
 * con el historial de estados de cada ítem. El tiempo de una etapa es desde
 * que el ítem entró hasta que pasó al estado siguiente; si vuelve a la misma
 * etapa, se suma. Solo cuentan los tramos cerrados: lo que todavía está
 * esperando no entra en el promedio (no se sabe cuánto va a tardar).
 */
const ETAPA_DE_ESTADO = {
  "Para analisis": "analisis",
  "En analisis": "analisis",
  "Para revision": "analisis",
  Autorizar: "autorizacion",
  "Para hacer OP": "op",
  Pedido: "op",
  Pendiente: "retiro",
  "En proceso": "retiro",
  "Para retirar": "retiro",
};
const ETAPAS = ["analisis", "autorizacion", "op", "retiro"];
const ESPERAN_ANALISIS = new Set(["Para analisis", "En analisis", "Para revision"]);
const ESPERAN_OP = new Set(["Para hacer OP", "Pedido"]);
const DIA = 24 * 60 * 60 * 1000;

/**
 * Lo comprado en $ (10/12/2026): la suma de las órdenes de pago hechas, ítem
 * por ítem con su precio total, de Berdina y de San Pablo, y por grupo. El
 * grupo no está en la OP: sale del ítem del pedido (pedidoId + itemId). Un
 * ítem cuyo pedido ya no está va a "Sin grupo".
 */
const comprado = (ops, pedidos) => {
  const grupoDe = new Map();
  for (const p of pedidos) for (const i of p.items || []) grupoDe.set(`${p._id}|${i._id}`, i.grupo);
  const vacio = () => ({ total: 0, porGrupo: {} });
  const r = { total: vacio(), berdina: vacio(), sanPablo: vacio() };
  for (const op of ops) {
    for (const i of op.items || []) {
      const monto = Number(i.precio_total) || 0;
      if (!monto) continue;
      const src = i._src || op.establecimiento;
      const lado = src === "berdina" ? r.berdina : src === "sanpablo" ? r.sanPablo : null;
      const grupo = grupoDe.get(`${i.pedidoId}|${i.itemId}`) || "Sin grupo";
      for (const destino of [r.total, lado].filter(Boolean)) {
        destino.total += monto;
        destino.porGrupo[grupo] = (destino.porGrupo[grupo] || 0) + monto;
      }
    }
  }
  return r;
};

/**
 * El gráfico por mes del año (10/12/2026): de los pedidos hechos en cada
 * mes, cuántos son y cuántos están hoy pendientes de análisis y de OP, con la
 * misma regla que las tarjetas (no lo acumulado de meses anteriores). Sumando
 * los meses da lo de las tarjetas. Los meses que no llegaron vuelven en null.
 */
const porMes = (pedidos, anio) => {
  const ahora = new Date();
  const meses = Array.from({ length: 12 }, (_, mes) =>
    anio < ahora.getFullYear() || mes <= ahora.getMonth() ? { hechos: 0, analisis: 0, op: 0 } : null
  );
  for (const p of pedidos) {
    // La fecha del pedido es un día ("AAAA-MM-DD" a las 0 hs UTC).
    const fecha = new Date(p.fecha);
    if (fecha.getUTCFullYear() !== anio) continue;
    const m = meses[fecha.getUTCMonth()];
    if (!m) continue;
    m.hechos += 1;
    const items = p.items || [];
    if (items.some((i) => ESPERAN_ANALISIS.has(i.estado))) m.analisis += 1;
    else if (items.some((i) => ESPERAN_OP.has(i.estado))) m.op += 1;
  }
  return meses;
};

export const comprasResumen = async (req, res) => {
  try {
    const anio = Number(req.query?.anio) || new Date().getFullYear();
    const campos = { fecha: 1, nro_pedido: 1, titulo: 1, origen: 1, servicio: 1, reparacionAnual: 1, "items.nombre_repuesto": 1, "items._id": 1, "items.grupo": 1, "items.estado": 1, "items.historial.estado": 1, "items.historial.fecha": 1 };
    const [berdina, sanPablo, ops] = await Promise.all([
      BerdinaPedido.find({}, campos).lean(),
      SanPabloPedido.find({}, campos).lean(),
      OC.find({}, { establecimiento: 1, "items.pedidoId": 1, "items.itemId": 1, "items._src": 1, "items.precio_total": 1 }).lean(),
    ]);
    const pedidos = [...berdina.map((p) => ({ ...p, _src: "berdina" })), ...sanPablo.map((p) => ({ ...p, _src: "sanpablo" }))];

    const tiempos = Object.fromEntries(ETAPAS.map((e) => [e, []]));
    const circuito = [];
    let analisis = 0;
    let op = 0;
    for (const p of pedidos) {
      const items = p.items || [];
      if (items.some((i) => ESPERAN_ANALISIS.has(i.estado))) analisis += 1;
      else if (items.some((i) => ESPERAN_OP.has(i.estado))) op += 1;
      for (const item of items) {
        const h = (item.historial || [])
          .filter((x) => x.fecha)
          .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
        const suma = {};
        for (let i = 0; i < h.length - 1; i += 1) {
          const etapa = ETAPA_DE_ESTADO[h[i].estado];
          if (!etapa) continue;
          suma[etapa] = (suma[etapa] || 0) + (new Date(h[i + 1].fecha) - new Date(h[i].fecha));
        }
        for (const [etapa, ms] of Object.entries(suma)) tiempos[etapa].push(ms / DIA);
        const retiro = h.find((x) => x.estado === "Retirado");
        if (h.length && retiro) circuito.push((new Date(retiro.fecha) - new Date(h[0].fecha)) / DIA);
      }
    }

    const promedio = (lista) => (lista.length ? Math.round((lista.reduce((a, b) => a + b, 0) / lista.length) * 10) / 10 : null);
    res.json({
      pedidos: pedidos.length,
      berdina: berdina.length,
      sanPablo: sanPablo.length,
      analisis,
      cerrados: pedidos.length - analisis - op,
      op,
      circuito: { dias: promedio(circuito), items: circuito.length },
      meses: porMes(pedidos, anio),
      // El detalle de las tarjetas (10/12/2026): cada pedido con su categoría,
      // la misma regla de los números. Lo filtra la pantalla.
      lista: pedidos
        .map((p) => {
          const items = p.items || [];
          const categoria = items.some((i) => ESPERAN_ANALISIS.has(i.estado))
            ? "analisis"
            : items.some((i) => ESPERAN_OP.has(i.estado))
              ? "op"
              : "cerrado";
          return {
            id: String(p._id),
            src: p._src,
            nro: p.nro_pedido,
            origen: p.origen,
            servicio: p.servicio,
            reparacionAnual: p.reparacionAnual,
            fecha: p.fecha,
            titulo: p.titulo || (items.length === 1 ? items[0].nombre_repuesto : "Varios"),
            items: items.length,
            estados: [...new Set(items.map((i) => i.estado))],
            categoria,
          };
        })
        .sort((a, b) => new Date(b.fecha) - new Date(a.fecha) || b.nro - a.nro),
      comprado: comprado(ops, pedidos),
      etapas: ETAPAS.map((e) => ({ etapa: e, dias: promedio(tiempos[e]), items: tiempos[e].length })),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
