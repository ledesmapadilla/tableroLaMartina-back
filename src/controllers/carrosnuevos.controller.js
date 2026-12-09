import CentroCosto from "../models/CentroCosto.js";
import IngresoSanPablo from "../models/IngresoSanPablo.js";
import { grupoDeEquipo } from "../catalogos/equipos.js";

// "Nuevo carro" de la página de Escaleras (09/12/2026): un carro porta
// escaleras hecho en el taller. Se da de alta su CC en el padrón (así aparece
// en Reparación carros, en los retiros y en Reunión) y entra a San Pablo: un
// ingreso de Escaleras con ese carro y 0 escaleras, marcado carroNuevo, con la
// fecha y quién lo construyó (en ingresadoPor). Con eso está en la tabla de
// ingresos y en el historial de carros. Se corrige y se borra como cualquier
// ingreso; al borrarlo se va también el CC si nada más lo usa. Va por el
// permiso de San Pablo, no por el de Altas: es el taller el que lo carga.
const EQUIPO = "Carro porta escaleras";

const limpiar = (v) => String(v ?? "").trim();
const escapar = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// POST { cosecha, cc, descripcion?, fecha, construidoPor, observaciones? }
export const createCarroNuevo = async (req, res) => {
  try {
    const cosecha = Number(req.body.cosecha);
    if (!Number.isInteger(cosecha) || cosecha < 2026) return res.status(400).json({ error: "Cosecha inválida" });
    const cc = limpiar(req.body.cc);
    if (!cc) return res.status(400).json({ error: "Poné el número del carro" });
    if (cc.toUpperCase() === "S/N") return res.status(400).json({ error: "El carro nuevo lleva número" });
    const fecha = req.body.fecha ? new Date(req.body.fecha) : null;
    if (!fecha || Number.isNaN(fecha.getTime())) return res.status(400).json({ error: "Poné la fecha" });
    const construidoPor = limpiar(req.body.construidoPor);
    if (!construidoPor) return res.status(400).json({ error: "Poné quién lo construyó" });
    if (await CentroCosto.exists({ cc: new RegExp(`^${escapar(cc)}$`, "i") })) {
      return res.status(400).json({ error: `Ya existe un CC ${cc}` });
    }

    const centro = await CentroCosto.create({
      cc,
      equipo: EQUIPO,
      grupo: grupoDeEquipo(EQUIPO),
      descripcion: limpiar(req.body.descripcion),
    });
    try {
      const entrada = await IngresoSanPablo.create({
        tipo: "escaleras",
        cosecha,
        sinCarro: true,
        carroNuevo: true,
        cc: centro._id,
        fechaIngreso: fecha,
        ingresadoPor: construidoPor,
        cantidadEscaleras: 0,
        observaciones: limpiar(req.body.observaciones),
      });
      res.status(201).json({ ...entrada.toObject(), cc: centro });
    } catch (error) {
      // Sin la entrada el carro quedaría a medias: se deshace el CC.
      await CentroCosto.deleteOne({ _id: centro._id });
      throw error;
    }
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};
