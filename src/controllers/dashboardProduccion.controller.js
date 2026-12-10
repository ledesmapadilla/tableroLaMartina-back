import ParteDiario from "../models/ParteDiario.js";
import Tarea from "../models/Tarea.js";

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

// Pulverizado en tancadas (10/12/2026): la nodriza llena a las pulverizadoras,
// así que sus tancadas y las de las demás cuentan el mismo trabajo dos veces.
// Deberían dar parecido; como no dan igual, va el promedio de las dos. Si
// falta una de las dos, va la otra sola.
const esNodriza = (nombre) => /nodriza/i.test(nombre);

// Las claves internas de cada campo (Berdina es "caspinchango").
const CAMPOS = { berdina: "caspinchango", sanPablo: "san-pablo" };

export const produccionResumen = async (req, res) => {
  try {
    const anio = Number(req.query?.anio) || new Date().getFullYear();
    const [tareas, grupos] = await Promise.all([
      Tarea.find({}, { tarea: 1, unidad: 1 }).lean(),
      ParteDiario.aggregate([
        {
          $match: {
            tarea: { $ne: null },
            fecha: { $gte: new Date(Date.UTC(anio, 0, 1)), $lt: new Date(Date.UTC(anio + 1, 0, 1)) },
          },
        },
        { $group: { _id: { campo: "$establecimiento", tarea: "$tarea" }, cantidad: { $sum: { $ifNull: ["$cantidad", 0] } }, horas: { $sum: "$totalHoras" }, partes: { $sum: 1 } } },
      ]),
    ]);
    const tareaDe = new Map(tareas.map((t) => [String(t._id), t]));

    const resultado = {};
    for (const [clave, campo] of Object.entries(CAMPOS)) {
      const porFamilia = {};
      for (const g of grupos.filter((x) => x._id.campo === campo)) {
        const tarea = tareaDe.get(String(g._id.tarea));
        if (!tarea) continue;
        const nombre = tarea.tarea;
        const familia = familiaDe(nombre);
        const unidad = tarea.unidad || "Sin unidad";
        const f = (porFamilia[`${familia}|${unidad}`] ||= { familia, unidad, cantidad: 0, horas: 0, partes: 0, tareas: [], tareaIds: [], nodriza: 0, resto: 0 });
        f.cantidad += g.cantidad || 0;
        if (esNodriza(nombre)) f.nodriza += g.cantidad || 0;
        else f.resto += g.cantidad || 0;
        f.horas += g.horas || 0;
        f.partes += g.partes;
        f.tareas.push(nombre);
        // Para el historial de la actividad (el Dashboard lleva ahí al tocarla).
        f.tareaIds.push(String(g._id.tarea));
      }
      resultado[clave] = Object.values(porFamilia)
        .map(({ nodriza, resto, ...f }) => {
          const promedia = f.familia === "Pulverizado" && f.unidad === "Tancadas" && nodriza > 0 && resto > 0;
          return promedia
            ? { ...f, cantidad: (nodriza + resto) / 2, nodriza: Math.round(nodriza), resto: Math.round(resto) }
            : f;
        })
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
    res.json({ anio, ...resultado });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
