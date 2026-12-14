import { SECCION_GENERAL, SECCIONES_MANITOU } from "./manitous.js";

// La reparación de las tolvas de San Pablo (31/10/2026), igual que las
// Manitou: General es la plantilla y cada tolva trabaja con la copia. A
// diferencia de las Manitou no son fijas: salen del padrón de CC y se les
// puede cambiar el código, por eso la sección lleva el id del CC y no el
// código (lo que va por id no hay que reescribirlo, ver renombrarCC.service.js).
//
// Los colectivos (09/12/2026) funcionan igual que las tolvas: son la otra
// familia que sale del padrón. Cada una:
//  - id       el `familia` que mandan el front y las consultas.
//  - equipo   el equipo del padrón de CC.
//  - grupo    el de Compras de lo que se pide desde ahí.
//  - general  la sección de la plantilla.
//  - prefijo  lo que va antes del id del CC en la sección de cada unidad.
//  - sistemas sus tarjetas. Igual que en el front (utils/sistemasManitou.js).
//  - solapa   su fecha límite total en FechaLimiteEscaleras.
//  - sinCC    los CC de su equipo que no son unidades (opcional).
export const SISTEMAS_TOLVA = ["balde", "mastil", "cilindros", "perno-central", "sistema-hidraulico", "pintura"];
// Las del checklist de mantenimiento de los colectivos (Mercedes Benz 1418).
// Electricidad y Carrocería separadas desde el 09/12/2026.
export const SISTEMAS_COLECTIVO = ["motor", "frenos", "tren-delantero-trasero", "transmision", "electricidad", "carroceria"];

export const FAMILIA_TOLVAS = {
  id: "tolvas",
  nombre: "Tolva",
  equipo: "Tolva",
  grupo: "Tolvas",
  general: "tolvas-general",
  prefijo: "tolva",
  sistemas: SISTEMAS_TOLVA,
  solapa: "tolvas",
};

export const FAMILIA_COLECTIVOS = {
  id: "colectivos",
  nombre: "Colectivo",
  equipo: "Colectivo",
  grupo: "Colectivos",
  general: "colectivos-general",
  prefijo: "colectivo",
  sistemas: SISTEMAS_COLECTIVO,
  solapa: "colectivos",
};

// Los carros porta escaleras (14/12/2026), igual que los colectivos, con una
// sola tarjeta: Reparación. Sin el "S/N" (`sinCC`): no es un carro.
export const SISTEMAS_CARRO_ESCALERAS = ["reparacion"];

export const FAMILIA_CARROS_ESCALERAS = {
  id: "carros-escaleras",
  nombre: "Carro",
  equipo: "Carro porta escaleras",
  grupo: "Carros porta escaleras",
  general: "carros-escaleras-general",
  prefijo: "carro",
  sistemas: SISTEMAS_CARRO_ESCALERAS,
  solapa: "carros",
  sinCC: ["S/N"],
};

export const FAMILIAS_PADRON = [FAMILIA_TOLVAS, FAMILIA_COLECTIVOS, FAMILIA_CARROS_ESCALERAS];

// Las unidades de una familia en el padrón de CC (para CentroCosto.find).
export const filtroPadron = (familia) => ({
  equipo: familia.equipo,
  ...(familia.sinCC && { cc: { $nin: familia.sinCC } }),
});

// Los de antes, para lo que sigue hablando de tolvas.
export const EQUIPO_TOLVA = FAMILIA_TOLVAS.equipo;
export const GRUPO_TOLVA = FAMILIA_TOLVAS.grupo;
export const SECCION_GENERAL_TOLVAS = FAMILIA_TOLVAS.general;

const ID_CC = /^([a-z]+)-([0-9a-f]{24})$/;

export const seccionDeUnidadPadron = (familia, id) => `${familia.prefijo}-${id}`;
export const seccionDeTolva = (id) => seccionDeUnidadPadron(FAMILIA_TOLVAS, id);

// La familia del padrón de una sección (la General o una unidad), o null.
export const familiaDeSeccion = (seccion) => {
  const m = ID_CC.exec(seccion);
  return FAMILIAS_PADRON.find((f) => seccion === f.general || (m && m[1] === f.prefijo)) ?? null;
};
// El id del CC de la sección de una unidad del padrón (tolva o colectivo), o null.
export const idDeSeccion = (seccion) => {
  const m = ID_CC.exec(seccion);
  return m && FAMILIAS_PADRON.some((f) => f.prefijo === m[1]) ? m[2] : null;
};
export const tolvaDeSeccion = (seccion) => (familiaDeSeccion(seccion) === FAMILIA_TOLVAS ? idDeSeccion(seccion) : null);

// La familia que manda el front (`familia` en la consulta o el cuerpo), o null: las Manitou.
export const familiaDe = (fuente) => FAMILIAS_PADRON.find((f) => f.id === fuente?.familia) ?? null;
export const familiaDeEquipo = (equipo) => FAMILIAS_PADRON.find((f) => f.equipo === equipo) ?? null;
// Lo que matchea las secciones de las unidades de una familia (no la General).
export const seccionesDeFamilia = (familia) => new RegExp(`^${familia.prefijo}-[0-9a-f]{24}$`);

export const esSeccionTolvas = (seccion) => familiaDeSeccion(seccion) === FAMILIA_TOLVAS;
export const esSeccion = (seccion) => SECCIONES_MANITOU.includes(seccion) || Boolean(familiaDeSeccion(seccion));
export const esSeccionGeneral = (seccion) => seccion === SECCION_GENERAL || FAMILIAS_PADRON.some((f) => f.general === seccion);
