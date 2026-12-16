import SanPabloPedido from '../models/SanPabloPedido.js'
import ChequeoSanPablo from '../models/ChequeoSanPablo.js'
import { revisarCambioDeItem } from '../permisos/pedidos.js'

// "AAAA-MM-DD" de hoy en Argentina. El servidor corre en UTC: desde las 21 hs
// su "hoy" ya es mañana y dejaría pasar un pedido con fecha a futuro.
const hoyArgentina = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())

// Con lean() (12/12/2026): la misma respuesta (comparada contra la base) en
// menos de la mitad del tiempo.
export const getAll = async (req, res) => {
  try {
    const pedidos = await SanPabloPedido.find({}, { 'items.historial': 0 }).sort({ nro_pedido: -1 }).lean()
    res.json(pedidos)
  } catch (error) {
    res.status(500).json({ error: error.message, stack: error.stack?.slice(0, 300) })
  }
}

// Un pedido solo, sin el historial de sus ítems. Lo usa Gerencia: al decidir
// sobre parte de una tanda necesita el resto del pedido para recalcular el
// umbral (28/09/2026).
export const getById = async (req, res) => {
  try {
    const pedido = await SanPabloPedido.findById(req.params.id, { 'items.historial': 0 })
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' })
    res.json(pedido)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
}

export const getHistorialItem = async (req, res) => {
  try {
    const pedido = await SanPabloPedido.findOne(
      { _id: req.params.id, 'items._id': req.params.itemId },
      { 'items.$': 1 }
    )
    if (!pedido) return res.status(404).json({ error: 'No encontrado.' })
    res.json(pedido.items[0]?.historial || [])
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
}

export const getItemsPorEstado = async (req, res) => {
  try {
    const { estado } = req.params
    const pedidos = await SanPabloPedido.find(
      { 'items.estado': estado },
      { nro_pedido: 1, fecha: 1, items: 1, archivo: 1, titulo: 1 }
    ).lean()
    const items = pedidos.flatMap(p =>
      p.items
        .filter(i => i.estado === estado)
        .map(({ historial: _, ...i }) => ({
          ...i,
          nro_pedido: p.nro_pedido,
          fecha: p.fecha,
          pedidoId: p._id,
          // El adjunto del pedido entero, si lo tiene.
          archivoPedido: p.archivo,
          tituloPedido: p.titulo,
        }))
    )
    res.json(items)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
}

export const getHistorialGerencia = async (req, res) => {
  try {
    const pedidos = await SanPabloPedido.find(
      { 'items.historial.usuario': 'Gerencia' },
      { nro_pedido: 1, fecha: 1, items: 1 }
    ).lean()
    const resultado = pedidos.flatMap(p =>
      p.items
        .filter(i => i.historial?.some(h => h.usuario === 'Gerencia'))
        .map(i => ({
          _id: i._id,
          nombre_repuesto: i.nombre_repuesto,
          cant: i.cant,
          // Lo que hace falta para el detalle del pedido, que Gerencia abre
          // tocando el número (20/09/2026), y el presupuesto adjunto.
          unidad: i.unidad,
          descripcion: i.descripcion,
          cc: i.cc,
          solicita: i.solicita,
          archivo: i.archivo,
          urgencia: i.urgencia,
          grupo: i.grupo,
          estado: i.estado,
          precio1: i.precio1,
          precio2: i.precio2,
          precio3: i.precio3,
          // El presupuesto elegido: el costo sale de ese y no siempre del mínimo.
          elegido: i.elegido,
          nro_pedido: p.nro_pedido,
          // Hecho desde Reparaciones: el número lleva una R (SP-R045).
          origen: i.origen,
          // De servicio: el número lleva una S al final (SP-045-S).
          servicio: i.servicio,
          reparacionAnual: i.reparacionAnual,
          anioReparacion: i.anioReparacion,
          fecha: p.fecha,
          pedidoId: p._id,
          accionesGerencia: i.historial.filter(h => h.usuario === 'Gerencia'),
        }))
    ).sort((a, b) => {
      const fa = a.accionesGerencia.at(-1)?.fecha
      const fb = b.accionesGerencia.at(-1)?.fecha
      return new Date(fb) - new Date(fa)
    })
    res.json(resultado)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
}

export const ping = (req, res) => res.json({ ok: true, ts: Date.now() })

export const crear = async (req, res) => {
  try {
    const { items } = req.body
    // La fecha del pedido es la del día en que se hace (10/12/2026): la pone
    // el servidor y no se acepta otra, para que no se pueda cargar un pedido
    // con fecha atrasada.
    const fecha = hoyArgentina()
    const titulo = String(req.body.titulo ?? '').trim() || undefined
    // De servicio: la marca va en el pedido y en cada ítem.
    const servicio = req.body.servicio === true || undefined
    // Reparación anual (16/12/2026): igual que servicio, con RA al final.
    const reparacionAnual = req.body.reparacionAnual === true || undefined
    // El año de la reparación anual (16/12/2026): el actual o el siguiente.
    const anioHoy = Number(fecha.slice(0, 4))
    const anioReparacion = reparacionAnual ? Number(req.body.anioReparacion) : undefined
    if (reparacionAnual && anioReparacion !== anioHoy && anioReparacion !== anioHoy + 1) {
      return res.status(400).json({ error: `La reparación anual tiene que ser de ${anioHoy} o ${anioHoy + 1}.` })
    }
    if (!items || items.length === 0) return res.status(400).json({ error: 'El pedido debe tener al menos un ítem.' })
    // Con más de un ítem el título es obligatorio (10/12/2026).
    if (items.length > 1 && !titulo) return res.status(400).json({ error: 'Un pedido con más de un ítem necesita un título.' })
    for (const item of items) {
      if (!item.nombre_repuesto?.trim()) return res.status(400).json({ error: 'Cada ítem debe tener nombre de repuesto.' })
      if (!item.urgencia) return res.status(400).json({ error: 'Cada ítem debe tener urgencia.' })
      if (!item.grupo) return res.status(400).json({ error: 'Cada ítem debe tener grupo.' })
    }
    const itemsConHistorial = items.map(item => ({
      ...item,
      servicio,
      reparacionAnual,
      anioReparacion,
      historial: [{ estado: 'Para analisis', usuario: item.solicita || 'Sistema', nota: 'Pedido creado' }],
    }))
    const nuevo = await new SanPabloPedido({ fecha, titulo, servicio, reparacionAnual, anioReparacion, items: itemsConHistorial }).save()
    res.status(201).json(nuevo)
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
}

export const actualizarItem = async (req, res) => {
  try {
    // fechaHistorial va aparte de los campos: es el día del cambio de estado
    // (por ejemplo, cuándo se retiró), no la fecha del ítem.
    const { usuario, nota, fechaHistorial, ...campos } = req.body

    // Qué puede tocar este rol (permisos/pedidos.js): las cuatro pantallas del
    // circuito usan este mismo PUT, así que el permiso de la ruta no alcanza.
    const actual = await SanPabloPedido.findOne(
      { _id: req.params.id, 'items._id': req.params.itemId },
      { 'items.$': 1 }
    ).lean()
    if (!actual?.items?.length) return res.status(404).json({ error: 'Pedido o ítem no encontrado.' })
    const negado = await revisarCambioDeItem(req.usuario?.rol, campos, actual.items[0].estado)
    if (negado) return res.status(negado.status).json({ error: negado.error })

    const setFields = {}
    Object.entries(campos).forEach(([k, v]) => { setFields[`items.$.${k}`] = v })
    const update = { $set: setFields }

    // Un apuro vale mientras el pedido siga esperando lo mismo: apenas cambia
    // de estado, el reclamo ya no aplica y se borra solo. Nadie tiene que
    // marcarlo como leído.
    if (campos.estado && campos.estado !== actual.items[0].estado && !('apuro' in campos)) {
      update.$unset = { 'items.$.apuro': '' }
    }
    if (campos.estado) {
      const fecha = fechaHistorial ? new Date(fechaHistorial) : new Date()
      if (Number.isNaN(fecha.getTime())) return res.status(400).json({ error: 'Fecha inválida.' })
      update.$push = { 'items.$.historial': { estado: campos.estado, usuario: usuario || 'Sistema', fecha, ...(nota ? { nota } : {}) } }
    }
    const updated = await SanPabloPedido.findOneAndUpdate(
      { _id: req.params.id, 'items._id': req.params.itemId },
      update,
      { new: true }
    )
    if (!updated) return res.status(404).json({ error: 'Pedido o ítem no encontrado.' })
    res.json(updated)
  } catch (error) {
    res.status(400).json({ error: error.message })
  }
}

export const borrarItem = async (req, res) => {
  try {
    const pedido = await SanPabloPedido.findById(req.params.id)
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' })
    pedido.items.pull(req.params.itemId)
    if (pedido.items.length === 0) {
      await SanPabloPedido.findByIdAndDelete(req.params.id)
      // Si salió de una tabla de Reparaciones (Manitous), el repuesto vuelve
      // a quedar guardado sin pedir: se puede corregir y pedir de nuevo.
      await ChequeoSanPablo.updateMany(
        { 'repuestos.pedido': pedido._id },
        { $set: { 'repuestos.$[r].pedido': null, 'repuestos.$[r].nro_pedido': null } },
        { arrayFilters: [{ 'r.pedido': pedido._id }] }
      )
    } else {
      await pedido.save()
    }
    res.json({ ok: true })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
}
