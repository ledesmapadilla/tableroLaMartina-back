import crypto from "crypto";
import Tractor from "../models/Tractor.js";
import Visita from "../models/Visita.js";
import HorometroTractor from "../models/HorometroTractor.js";
import CambioHorometro from "../models/CambioHorometro.js";
import KilometroColectivo from "../models/KilometroColectivo.js";
import DashboardMes from "../models/DashboardMes.js";
import ServiceTractor from "../models/ServiceTractor.js";
import TrabajoTractor from "../models/TrabajoTractor.js";
import Camioneta from "../models/Camioneta.js";
import Service from "../models/Service.js";
import Kilometro from "../models/Kilometro.js";
import Parada from "../models/Parada.js";
import TrabajoCamioneta from "../models/TrabajoCamioneta.js";
import Colectivo from "../models/Colectivo.js";
import ServiceColectivo from "../models/ServiceColectivo.js";
import { calcularUltimosHorometros, conAcumuladas } from "./servicestractor.controller.js";
import { calcularUltimosKilometrajes } from "./servicescolectivo.controller.js";

/**
 * Mantenimiento por mes, para los gráficos del Dashboard (30/11/2026).
 *
 * Por cada mes del año, cómo estaba la flota el ÚLTIMO DÍA de ese mes (el mes
 * en curso, hoy): cuántas unidades tenían el service atrasado y cuántas
 * estaban paradas ese día. Ese día "castiga" a todo el mes, a pedido del
 * usuario. Con las mismas reglas que las tarjetas de arriba del Dashboard y
 * sus tablas:
 *  - Tractores: Atrasado + Sin service de Tractores › Preventivo (con el
 *    horómetro y el último service del año que había ese día). Parado: un
 *    trabajo con máquina parada empezado hasta ese día y sin terminar ese día.
 *    El trabajo no guarda cuándo se terminó: se toma el día en que se lo
 *    marcó Terminada (updatedAt). Sin el grupo 8 (En desuso).
 *  - Camionetas: Atrasado de Último service (kilometraje y service del año
 *    hasta ese día). Paradas: las paradas abiertas ese día (fecha de parada y
 *    de arranque) y los trabajos con máquina parada, como los tractores.
 *  - Colectivos: Atrasado de Colectivos › Preventivo. No tienen paradas.
 *
 * Los meses antes del primer dato cargado de una flota vuelven en null (sin
 * barra): sin lecturas, todas saldrían "sin service".
 *
 * Las reglas de estado son copia de las del front (utils/estadoTractor.js,
 * utils/estadoColectivo.js, utils/serviceHelpers.js): si cambian allá,
 * cambiarlas acá.
 */

const GRUPO_EN_DESUSO = 8;
const UNIDADES = { hs: { intervalo: 250 }, km: { intervalo: 10000 } };
const ESTADOS_TERMINADOS = ["terminada", "terminado", "realizado", "realizada", "finalizado", "finalizada"];

const dia = (f) => (f ? new Date(f).toISOString().slice(0, 10) : "");
const limpiarCC = (cc) => String(cc || "").replace(/^cc\s*/i, "").trim();
const terminado = (estado) => ESTADOS_TERMINADOS.includes(String(estado || "").toLowerCase().trim());
// Un trabajo con máquina parada estaba abierto ese día.
const trabajoParadoEn = (t, hasta) =>
  t.maquinaParada && dia(t.fecha) <= hasta && (!terminado(t.estado) || dia(t.updatedAt) > hasta);

// ── Las reglas de estado (copia del front) ──
const horasDe = (obj) => (typeof obj?.acumuladas === "number" ? obj.acumuladas : obj?.horometro);
const baseDe = (obj) =>
  typeof obj?.acumuladas === "number" && typeof obj?.horometro === "number" ? obj.acumuladas - obj.horometro : 0;
const estadoTractor = (hmObj, reg, intervalo) => {
  const hsActuales = horasDe(hmObj);
  const base = baseDe(hmObj);
  const hsDelService = typeof horasDe(reg) === "number" ? horasDe(reg) : null;
  const numeroActual = hmObj?.numeroHorometro || 1;
  const numeroService = reg?.numeroHorometro || 1;
  const reinicia = numeroActual > (hsDelService !== null ? numeroService : 1);
  const hsUltimoService = reinicia ? base : hsDelService;
  if (typeof hsUltimoService !== "number" || isNaN(hsUltimoService)) return "Sin service";
  if (typeof hsActuales !== "number" || isNaN(hsActuales)) return "Al día";
  return hsUltimoService + intervalo - hsActuales <= 0 ? "Atrasado" : "Al día";
};
const intervaloCamioneta = (patente, kmsService, odoActual) => {
  const pat = String(patente || "").replace(/\s+/g, "").toUpperCase();
  if (pat === "AI245HB" && (kmsService ?? odoActual ?? 0) < 45000) return 15000;
  return 10000;
};

// El último de cada unidad hasta ese día (la lista viene de más nuevo a más viejo).
const ultimoPorUnidad = (lista, campo, hasta) => {
  const mapa = new Map();
  for (const r of lista) {
    if (dia(r.fecha) > hasta) continue;
    const id = String(r[campo]);
    if (!mapa.has(id)) mapa.set(id, r);
  }
  return mapa;
};

// Los días de corte del año: el último de cada mes, y hoy en el mes en curso.
const cortesDelAnio = (anio) => {
  const hoy = dia(new Date());
  const cortes = [];
  for (let m = 0; m < 12; m++) {
    const ultimo = dia(new Date(Date.UTC(anio, m + 1, 0)));
    const primero = `${anio}-${String(m + 1).padStart(2, "0")}-01`;
    if (primero > hoy) break;
    cortes.push(ultimo < hoy ? ultimo : hoy);
  }
  return cortes;
};

const porcentajeActivos = (total, paradas) =>
  total > 0 && paradas !== null ? Math.round(((total - paradas) / total) * 100) : null;

async function tractores(anio, cortes) {
  const inicio = new Date(Date.UTC(anio, 0, 1));
  const [flota, services, trabajos, mapas] = await Promise.all([
    Tractor.find({ gruppo: { $ne: GRUPO_EN_DESUSO } }).select("cc unidad").lean(),
    ServiceTractor.find({ fecha: { $gte: inicio } }).sort({ fecha: -1, createdAt: -1 }).lean(),
    TrabajoTractor.find({ maquinaParada: true }).select("tractor fecha estado maquinaParada updatedAt").lean(),
    calcularUltimosHorometros({ hastas: cortes }),
  ]);
  const conHoras = await conAcumuladas(services);
  const primerDato = conHoras.length ? dia(conHoras[conHoras.length - 1].fecha) : null;

  return cortes.map((hasta, i) => {
    if (!primerDato || hasta < primerDato) return null;
    const ultimos = ultimoPorUnidad(conHoras, "tractor", hasta);
    const parados = new Set(trabajos.filter((t) => trabajoParadoEn(t, hasta)).map((t) => String(t.tractor)));
    let atrasados = 0;
    let paradas = 0;
    for (const t of flota) {
      if (parados.has(String(t._id))) {
        // Parado manda sobre el estado del service, como en la tabla.
        paradas += 1;
        continue;
      }
      const reg = ultimos.get(String(t._id));
      const hmObj = mapas[i][t.cc] || mapas[i][limpiarCC(t.cc)];
      const intervalo = reg?.intervalo || (UNIDADES[t.unidad] || UNIDADES.hs).intervalo;
      const estado = estadoTractor(hmObj, reg, intervalo);
      if (estado === "Atrasado" || estado === "Sin service") atrasados += 1;
    }
    return { atrasados, paradas, total: flota.length, activos: porcentajeActivos(flota.length, paradas) };
  });
}

async function camionetas(anio, cortes) {
  const inicio = new Date(Date.UTC(anio, 0, 1));
  const [flota, services, kms, paradas, trabajos] = await Promise.all([
    Camioneta.find().select("patente").lean(),
    Service.find({ fecha: { $gte: inicio } }).sort({ fecha: -1, createdAt: -1 }).lean(),
    Kilometro.find().select("camioneta fecha kms createdAt").sort({ fecha: -1, createdAt: -1 }).lean(),
    Parada.find().select("camioneta fechaParada fechaArranque").lean(),
    TrabajoCamioneta.find({ maquinaParada: true }).select("camioneta fecha estado maquinaParada updatedAt").lean(),
  ]);
  const fechas = [...services.map((s) => dia(s.fecha)), ...kms.map((k) => dia(k.fecha))].filter(Boolean).sort();
  const primerDato = fechas[0] || null;

  return cortes.map((hasta) => {
    if (!primerDato || hasta < primerDato) return null;
    const ultimoService = ultimoPorUnidad(services, "camioneta", hasta);
    const ultimoKm = ultimoPorUnidad(kms, "camioneta", hasta);
    let atrasados = 0;
    for (const c of flota) {
      const srv = ultimoService.get(String(c._id));
      const km = ultimoKm.get(String(c._id));
      if (km?.kms == null || srv?.kms == null) continue;
      const odo = Number(km.kms);
      if (odo - srv.kms >= intervaloCamioneta(c.patente, srv.kms, odo)) atrasados += 1;
    }
    const paradasIds = new Set([
      ...paradas
        .filter((p) => dia(p.fechaParada) <= hasta && (!p.fechaArranque || dia(p.fechaArranque) > hasta))
        .map((p) => String(p.camioneta)),
      ...trabajos.filter((t) => trabajoParadoEn(t, hasta)).map((t) => String(t.camioneta)),
    ]);
    const cantParadas = flota.filter((c) => paradasIds.has(String(c._id))).length;
    return {
      atrasados,
      paradas: cantParadas,
      total: flota.length,
      activos: porcentajeActivos(flota.length, cantParadas),
    };
  });
}

async function colectivos(anio, cortes) {
  const inicio = new Date(Date.UTC(anio, 0, 1));
  const [flota, services, mapas] = await Promise.all([
    Colectivo.find().select("cc").lean(),
    ServiceColectivo.find({ fecha: { $gte: inicio } }).sort({ fecha: -1, createdAt: -1 }).lean(),
    calcularUltimosKilometrajes({ hastas: cortes }),
  ]);
  const primerDato = services.length ? dia(services[services.length - 1].fecha) : null;

  return cortes.map((hasta, i) => {
    if (!primerDato || hasta < primerDato) return null;
    const ultimos = ultimoPorUnidad(services, "colectivo", hasta);
    let atrasados = 0;
    for (const c of flota) {
      const reg = ultimos.get(String(c._id));
      const kmObj = mapas[i][c.cc] || mapas[i][limpiarCC(c.cc)];
      if (typeof reg?.kilometraje !== "number" || typeof kmObj?.kilometraje !== "number") continue;
      if (reg.kilometraje + (reg.intervalo || 10000) - kmObj.kilometraje <= 0) atrasados += 1;
    }
    return { atrasados, paradas: null, total: flota.length, activos: null };
  });
}

// ── Para no recalcular (30/11/2026) ──
//
// 1) Los meses ya calculados quedan guardados (DashboardMes) con la firma de
//    los datos que usaron; solo se recalcula el mes cuya firma cambió (el mes
//    en curso casi siempre, uno viejo si alguien cargó algo tarde).
// 2) La respuesta entera se guarda 10 minutos en memoria: si varios abren el
//    Dashboard seguido, se arma una vez.

// Subirla cuando cambie alguna regla de la cuenta: invalida todo lo guardado.
const VERSION_CUENTA = 1;
const DIEZ_MINUTOS = 10 * 60 * 1000;
const enMemoria = new Map(); // anio -> { hasta, respuesta }
// Para las pruebas: olvida lo guardado en memoria.
export const olvidarMemoriaDashboard = () => enMemoria.clear();

// Las colecciones de las que sale la cuenta, con su campo de fecha. Las de la
// flota no tienen fecha: cualquier cambio en ellas cuenta para todos los meses.
const FUENTES = [
  [ServiceTractor, "fecha"],
  [TrabajoTractor, "fecha"],
  [Service, "fecha"],
  [Kilometro, "fecha"],
  [Parada, "fechaParada"],
  [TrabajoCamioneta, "fecha"],
  [ServiceColectivo, "fecha"],
  [KilometroColectivo, "fecha"],
  [Visita, "fecha"],
  [HorometroTractor, "fecha"],
  [CambioHorometro, "fecha"],
];
const FLOTAS = [Tractor, Camioneta, Colectivo];

const diaDe = (f) => (typeof f === "string" ? f.slice(0, 10) : dia(f));
const instante = (f) => (f ? new Date(f).toISOString() : "");

/** La firma de cada corte: cuántos registros había hasta ese día y el último tocado. */
const firmasDe = async (cortes) => {
  const [fuentes, flotas] = await Promise.all([
    Promise.all(FUENTES.map(([Modelo, campo]) => Modelo.find({}, { [campo]: 1, updatedAt: 1 }).lean())),
    Promise.all(FLOTAS.map((Modelo) => Modelo.find({}, { updatedAt: 1 }).lean())),
  ]);
  const deFlota = flotas.map((l) => [l.length, l.reduce((m, d) => (instante(d.updatedAt) > m ? instante(d.updatedAt) : m), "")]);
  return cortes.map((hasta) => {
    const partes = fuentes.map((lista, i) => {
      const campo = FUENTES[i][1];
      let n = 0;
      let ultimo = "";
      for (const d of lista) {
        if (diaDe(d[campo]) > hasta) continue;
        n += 1;
        const u = instante(d.updatedAt);
        if (u > ultimo) ultimo = u;
      }
      return [n, ultimo];
    });
    const texto = JSON.stringify([VERSION_CUENTA, hasta, partes, deFlota]);
    return crypto.createHash("sha1").update(texto).digest("hex");
  });
};

// GET /api/dashboard/mantenimiento-mensual?anio=2026
export const mantenimientoMensual = async (req, res) => {
  try {
    const anio = Number(req.query.anio) || new Date().getUTCFullYear();
    const guardada = enMemoria.get(anio);
    if (guardada && guardada.hasta > Date.now()) return res.json(guardada.respuesta);

    const cortes = cortesDelAnio(anio);
    const [firmas, guardados] = await Promise.all([firmasDe(cortes), DashboardMes.find({ anio }).lean()]);
    const porMes = new Map(guardados.map((g) => [g.mes, g]));

    // Los meses que hay que calcular: los que no están o cambiaron.
    const aCalcular = cortes
      .map((corte, i) => ({ corte, mes: i + 1, firma: firmas[i] }))
      .filter(({ mes, firma }) => porMes.get(mes)?.firma !== firma);

    if (aCalcular.length) {
      const subCortes = aCalcular.map((m) => m.corte);
      const [t, c, co] = await Promise.all([
        tractores(anio, subCortes),
        camionetas(anio, subCortes),
        colectivos(anio, subCortes),
      ]);
      const nuevos = aCalcular.map((m, j) => ({
        ...m,
        datos: { tractores: t[j], camionetas: c[j], colectivos: co[j] },
      }));
      await DashboardMes.bulkWrite(
        nuevos.map((n) => ({
          updateOne: {
            filter: { anio, mes: n.mes },
            update: { $set: { corte: n.corte, firma: n.firma, datos: n.datos } },
            upsert: true,
          },
        }))
      );
      nuevos.forEach((n) => porMes.set(n.mes, n));
    }

    const datosDe = (clave) => cortes.map((_, i) => porMes.get(i + 1)?.datos?.[clave] ?? null);
    const respuesta = {
      anio,
      cortes,
      tractores: datosDe("tractores"),
      camionetas: datosDe("camionetas"),
      colectivos: datosDe("colectivos"),
      recalculados: aCalcular.map((m) => m.mes),
    };
    enMemoria.set(anio, { hasta: Date.now() + DIEZ_MINUTOS, respuesta });
    res.json(respuesta);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
