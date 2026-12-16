import ParteDiario from "../models/ParteDiario.js";
import Tarea from "../models/Tarea.js";
import { periodosDelAnio } from "./periodos.controller.js";

/**
 * La parte de Producción del Dashboard (10/12/2026): por campo (Berdina y San
 * Pablo), la cantidad de los partes del año en la unidad de cada tarea
 * (tancadas, plantas, horas, hectáreas), agrupada por familia de tarea y
 * unidad: unidades distintas no se suman (Desmalezado Mecánico va en plantas
 * y Desmalezado x Ha en hectáreas). Las horas del turno van aparte, de dato.
 * Las tareas parecidas van juntas (todos los pulverizados, los herbicidas,
 * los desmalezados...). La familia sale del nombre de la tarea, así una tarea
 * nueva cae sola en su grupo; la que no se parece a ninguna va con su nombre.
 * Los partes sin tarea no cuentan.
 */
const FAMILIAS = [
  // Con arco va aparte (10/12/2026): se mide en plantas, no en tancadas.
  [/pulverizado\s+con\s+arco/i, "Pulv. con arco"],
  [/pulveriz|turbo/i, "Pulverizado"],
  [/herbicida/i, "Herbicida"],
  [/desmalez/i, "Desmalezado"],
  [/riego/i, "Riego"],
  [/fertiliz/i, "Fertilización"],
  [/moto\s*generador|motor\s*generador/i, "Motogenerador"],
  [/horas\s+(tractor|m[aá]quina)/i, "Horas tractor y máquina"],
  [/horas\s+la\s+martina/i, "Horas La Martina"],
];
const familiaDe = (nombre) => FAMILIAS.find(([re]) => re.test(nombre))?.[1] || nombre;

// Pulverizado en tancadas: la nodriza llena a las pulverizadoras, así que sus
// tancadas y las de las demás cuentan el mismo trabajo dos veces. Desde el
// 16/12/2026 van todas las tancadas menos las de la nodriza (antes, el
// promedio de las dos).
const esNodriza = (nombre) => /nodriza/i.test(nombre);

// Las claves internas de cada campo (Berdina es "caspinchango").
const CAMPOS = { berdina: "caspinchango", sanPablo: "san-pablo" };

const UN_DIA = 24 * 60 * 60 * 1000;
const dosDigitos = (n) => String(n).padStart(2, "0");

/**
 * Qué partes entran (16/12/2026): los de la certificación, con sus cortes y
 * no por mes calendario. Un mes (?mes=1..12) es su período de certificación en
 * ese campo; sin mes, el año va del inicio de enero al cierre de diciembre.
 * Igual que la planilla: los partes que alguien dejó a mano en un mes
 * (`periodo`) van en ese mes y no en el de su fecha.
 */
const filtroDeCampo = async (campo, anio, mes) => {
  const periodos = await periodosDelAnio(campo, anio);
  const primero = periodos[(mes || 1) - 1];
  const ultimo = periodos[(mes || 12) - 1];
  const desde = new Date(primero.desde);
  const hasta = new Date(ultimo.hasta);
  const periodo = mes ? `${anio}-${dosDigitos(mes)}` : new RegExp(`^${anio}-\\d{2}$`);
  return {
    desde,
    hasta,
    match: {
      establecimiento: campo,
      tarea: { $ne: null },
      $or: [
        { periodo },
        { fecha: { $gte: desde, $lte: new Date(hasta.getTime() + UN_DIA - 1) }, periodo: { $in: [null, ""] } },
      ],
    },
  };
};

export const produccionResumen = async (req, res) => {
  try {
    const anio = Number(req.query?.anio) || new Date().getFullYear();
    const mesPedido = Number(req.query?.mes);
    const mes = Number.isInteger(mesPedido) && mesPedido >= 1 && mesPedido <= 12 ? mesPedido : null;
    const filtros = await Promise.all(Object.values(CAMPOS).map((campo) => filtroDeCampo(campo, anio, mes)));
    const [tareas, ...porCampo] = await Promise.all([
      Tarea.find({}, { tarea: 1, unidad: 1 }).lean(),
      ...filtros.map(({ match }) =>
        ParteDiario.aggregate([
          { $match: match },
          { $group: { _id: { campo: "$establecimiento", tarea: "$tarea" }, cantidad: { $sum: { $ifNull: ["$cantidad", 0] } }, horas: { $sum: "$totalHoras" }, partes: { $sum: 1 } } },
        ])
      ),
    ]);
    const tareaDe = new Map(tareas.map((t) => [String(t._id), t]));

    const resultado = {};
    // El corte de cada campo, para mostrarlo en su tarjeta.
    const periodos = {};
    for (const [i, [clave]] of Object.entries(CAMPOS).entries()) {
      const porFamilia = {};
      periodos[clave] = { desde: filtros[i].desde, hasta: filtros[i].hasta };
      for (const g of porCampo[i]) {
        const tarea = tareaDe.get(String(g._id.tarea));
        if (!tarea) continue;
        const nombre = tarea.tarea;
        const familia = familiaDe(nombre);
        const unidad = tarea.unidad || "Sin unidad";
        if (familia === "Pulverizado" && unidad === "Tancadas" && esNodriza(nombre)) continue;
        const f = (porFamilia[`${familia}|${unidad}`] ||= { familia, unidad, cantidad: 0, horas: 0, partes: 0, tareas: [], tareaIds: [] });
        f.cantidad += g.cantidad || 0;
        f.horas += g.horas || 0;
        f.partes += g.partes;
        f.tareas.push(nombre);
        // Para el historial de la actividad (el Dashboard lleva ahí al tocarla).
        f.tareaIds.push(String(g._id.tarea));
      }
      resultado[clave] = Object.values(porFamilia)
        .map((f) => ({
          ...f,
          cantidad: Math.round(f.cantidad * 10) / 10,
          horas: Math.round(f.horas * 10) / 10,
          tareas: [...new Set(f.tareas)].sort(),
          tareaIds: [...new Set(f.tareaIds)],
        }))
        .filter((f) => f.cantidad > 0)
        .sort((a, b) => a.unidad.localeCompare(b.unidad) || b.cantidad - a.cantidad);
    }
    res.json({ anio, mes, periodos, ...resultado });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
