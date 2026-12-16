import mongoose from 'mongoose'
import { archivoAdjuntoSchema } from './archivoAdjunto.js'
import { EQUIPOS } from '../catalogos/equipos.js'

// Los grupos fijos más los del catálogo de equipos (03/11/2026): un equipo
// nuevo en catalogos/equipos.js tiene que poder pedirse sin tocar esta lista.
const GRUPOS = [...new Set(['Pulverizadora', 'Chancho', 'Nodriza', 'Desmalezadora', 'Herbicida', 'Abonadora', 'Riego', 'Arquito', 'Tractores', 'Camioneta', 'Manitou', 'Tolvas', 'Colectivos', 'Taller', 'Herreria', 'Gomeria', 'Stock', 'Otros', ...EQUIPOS.map((e) => e.grupo)])]

const historialItemSchema = new mongoose.Schema({
  fecha:   { type: Date, default: Date.now },
  estado:  { type: String },
  usuario: { type: String },
  nota:    { type: String },
}, { _id: false })

const itemSchema = new mongoose.Schema({
  nombre_repuesto: { type: String, required: true, trim: true },
  cant:            { type: Number, min: 1 },
  unidad:          { type: String, trim: true },
  descripcion:     { type: String, trim: true },
  urgencia:        { type: String, enum: ['Baja', 'Media', 'Alta', 'Crítica'], required: true, default: 'Media' },
  grupo:           { type: String, enum: GRUPOS, required: true },
  cc:              { type: String, trim: true },
  solicita:        { type: String, trim: true },
  estado:          { type: String, enum: ['Para analisis', 'Para revision', 'En analisis', 'Pedido', 'Para hacer OP', 'Autorizar', 'Pendiente', 'En proceso', 'Para retirar', 'Retirado', 'Completado', 'Cancelado', 'Rechazado'], default: 'Para analisis' },
  historial:  { type: [historialItemSchema], default: [] },
  stock:      { type: Number },
  proveedor1: { type: String },
  precio1:    { type: Number },
  proveedor2: { type: String },
  precio2:    { type: Number },
  proveedor3: { type: String },
  precio3:    { type: Number },
  // Cuál de los tres presupuestos vale (1, 2 o 3). Vacío: el más barato.
  elegido:    { type: Number, min: 1, max: 3 },
  // Lo que anota el analista al analizar el ítem: por qué eligió ese
  // presupuesto, si hay que esperar, lo que sea (22/09/2026).
  observaciones: { type: String, trim: true },
  // Un apuro: quien lo reclamó y cuándo (20/09/2026). Lo pone cualquiera que
  // vea el pedido cuando el siguiente del circuito se está demorando, y el
  // back lo borra solo cuando el ítem cambia de estado.
  apuro: {
    type: new mongoose.Schema(
      {
        fecha: { type: Date, default: Date.now },
        por: { type: String, trim: true },
      },
      { _id: false }
    ),
    default: undefined,
  },
  oc:         { type: String },
  // Hecho desde Reparaciones San Pablo (06/10/2026): el número lleva una R
  // (SP-R045). Va también en el pedido; en el ítem viaja a todas las pantallas.
  origen:     { type: String, enum: ['reparaciones'], default: undefined },
  // Un pedido de servicio (29/10/2026): el número lleva una S al final
  // (SP-045-S). Va también en el pedido; en el ítem viaja a todas las pantallas.
  servicio:   { type: Boolean, default: undefined },
  // Reparación anual (16/12/2026): el número lleva RA al final (B-045-RA).
  reparacionAnual: { type: Boolean, default: undefined },
  // El año de la reparación anual (16/12/2026): el del pedido o el siguiente.
  anioReparacion: { type: Number, default: undefined },
  // El adjunto del ítem (19/09/2026): el presupuesto que sube el analista o lo
  // que suma el taller al pedir. El archivo vive en Cloudinary; acá queda la
  // URL con la que se abre, el nombre con el que se subió y el public_id con el
  // que se borra. `tipo` es "image" o "raw" (los PDF), que es lo que pide
  // Cloudinary para borrarlo.
  archivo: {
    type: new mongoose.Schema(
      {
        url: { type: String, required: true },
        nombre: { type: String, trim: true },
        publicId: { type: String, required: true },
        tipo: { type: String, enum: ["image", "raw"], default: "image" },
        subidoPor: { type: String, trim: true },
        fecha: { type: Date, default: Date.now },
      },
      { _id: false }
    ),
    default: undefined,
  },
})

const pedidoSchema = new mongoose.Schema({
  nro_pedido: { type: Number, index: true },
  fecha:      { type: Date, required: true },
  items:      [itemSchema],
  // Lo que abarca a todos los ítems (28/09/2026): el presupuesto único, el
  // remito de todo lo pedido. El de cada ítem sigue en el ítem.
  archivo:    { type: archivoAdjuntoSchema, default: undefined },
  // El título de un pedido de varios ítems (28/10/2026): lo que se ve en la
  // fila del pedido en lugar de "Varios". Opcional.
  titulo:     { type: String, trim: true, maxlength: 80, default: undefined },
  // 'reparaciones' si salió de Reparaciones San Pablo: el número lleva una R.
  origen:     { type: String, enum: ['reparaciones'], default: undefined },
  // true si es un pedido de servicio: el número lleva una S al final.
  servicio:   { type: Boolean, default: undefined },
  // Reparación anual (16/12/2026): el número lleva RA al final (B-045-RA).
  reparacionAnual: { type: Boolean, default: undefined },
  // El año de la reparación anual (16/12/2026): el del pedido o el siguiente.
  anioReparacion: { type: Number, default: undefined },
}, { timestamps: true })

pedidoSchema.index({ 'items.estado': 1 })

pedidoSchema.pre('save', async function () {
  if (this.isNew && !this.nro_pedido) {
    // Solo el número, no el pedido entero con sus ítems e historial (06/11/2026).
    const last = await mongoose.model('SanPabloPedido').findOne({ nro_pedido: { $exists: true } }, { nro_pedido: 1 }).sort({ nro_pedido: -1 }).lean()
    this.nro_pedido = last?.nro_pedido ? last.nro_pedido + 1 : 1
  }
})

export default mongoose.model('SanPabloPedido', pedidoSchema)
