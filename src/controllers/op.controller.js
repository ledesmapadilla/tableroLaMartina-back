// Ordenes de pago (OP). El modelo sigue llamandose OC —y la coleccion 'ocs'—
// del nombre anterior (orden de compra): renombrarlo cambiaria de coleccion y
// dejaria afuera las ordenes ya emitidas.

import OC from '../models/OC.js'
import BerdinaPedido from '../models/BerdinaPedido.js'
import SanPabloPedido from '../models/SanPabloPedido.js'
import Proveedor from '../models/Proveedor.js'

export const getAll = async (req, res) => {
  try {
    const ocs = await OC.find().sort({ createdAt: -1 }).lean()
    res.json(ocs)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
}

/**
 * A qué proveedor se le compró cada ítem (12/12/2026): { itemId: razón
 * social }. Lo usan las tablas de pedidos para la columna del proveedor; antes
 * bajaban todas las órdenes de pago y todos los proveedores para armarlo en
 * el navegador. Misma regla que entonces: de la OP más nueva a la más vieja,
 * y la que se lee última queda.
 */
export const proveedoresPorItem = async (req, res) => {
  try {
    const [ocs, proveedores] = await Promise.all([
      OC.find({}, { 'items.itemId': 1, 'items.proveedor': 1 }).sort({ createdAt: -1 }).lean(),
      Proveedor.find({}, { razonsocial: 1 }).lean(),
    ])
    const nombres = new Map(proveedores.map((p) => [String(p._id), p.razonsocial]))
    const mapa = {}
    for (const oc of ocs) {
      for (const it of oc.items || []) {
        const nombre = nombres.get(String(it.proveedor))
        if (it.itemId && nombre) mapa[String(it.itemId)] = nombre
      }
    }
    res.json(mapa)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
}

export const getByDisplay = async (req, res) => {
  try {
    const oc = await OC.findOne({ nro_oc_display: req.params.display })
    if (!oc) return res.status(404).json({ error: 'Orden de pago no encontrada' })
    res.json(oc)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
}

/**
 * Aplica la compra de un ítem a su pedido (en memoria; el que llama guarda).
 *
 * El comprador puede comprar menos de lo pedido. El resto se separa en un
 * ítem nuevo del mismo pedido, con la misma descripción y el mismo análisis:
 * vuelve a "Para hacer OP" (queda pendiente para el comprador, sin volver a
 * Gerencia) o queda "Rechazado" con el motivo. Así cada ítem sigue teniendo
 * una sola cantidad y un solo estado, y ninguna pantalla tiene que saber de
 * compras parciales.
 */
const aplicarCompra = (pedido, opItemb, nroOP) => {
  const item = pedido.items.id(opItemb.itemId)
  if (!item) return
  const pedida = typeof item.cant === 'number' ? item.cant : null
  const comprada = Number(opItemb.cant)
  const parcial = pedida != null && Number.isInteger(comprada) && comprada >= 1 && comprada < pedida
  const ahora = new Date()

  if (parcial) {
    const resto = pedida - comprada
    const rechaza = opItemb.resto?.accion === 'rechazar'
    const motivo = String(opItemb.resto?.motivo || '').trim()
    const estado = rechaza ? 'Rechazado' : 'Para hacer OP'
    const copia = item.toObject()
    delete copia._id
    delete copia.oc
    pedido.items.push({
      ...copia,
      cant: resto,
      estado,
      historial: [
        ...(copia.historial || []),
        {
          estado,
          usuario: 'Comprador',
          fecha: ahora,
          nota: rechaza
            ? `Rechazo parcial: ${resto} de ${pedida}${motivo ? ` · ${motivo}` : ''}`
            : `Saldo pendiente: ${resto} de ${pedida} (compra parcial en ${nroOP})`,
        },
      ],
    })
    item.cant = comprada
  }

  item.estado = 'Para retirar'
  item.oc = nroOP
  item.historial.push({
    estado: 'Para retirar',
    usuario: 'Comprador',
    fecha: ahora,
    nota: parcial ? `OP generada: ${nroOP} · compra parcial: ${comprada} de ${pedida}` : `OP generada: ${nroOP}`,
  })
}

export const crear = async (req, res) => {
  try {
    const { items, total, establecimiento } = req.body
    if (!items || items.length === 0) return res.status(400).json({ error: 'La OP debe tener al menos un ítem.' })

    // Cada ítem tiene que seguir "Para hacer OP" (26/09/2026): mientras el
    // comprador arma la orden, el analista puede haber vuelto uno a análisis
    // o alguien rechazarlo, y no se compra lo que ya no está para comprar.
    const noDisponibles = []
    for (const opItemb of items) {
      const Model = opItemb._src === 'berdina' ? BerdinaPedido : SanPabloPedido
      const pedido = await Model.findOne(
        { _id: opItemb.pedidoId, 'items._id': opItemb.itemId },
        { 'items.$': 1 }
      ).lean()
      const estado = pedido?.items?.[0]?.estado
      if (estado !== 'Para hacer OP') {
        noDisponibles.push(`${opItemb.nombre_repuesto} (${estado || 'ya no existe'})`)
      }
    }
    if (noDisponibles.length) {
      return res.status(409).json({
        error: `Estos ítems ya no están para hacer OP: ${noDisponibles.join(', ')}. Quitalos de la orden y volvé a generarla.`,
      })
    }

    const prefijo = establecimiento === 'berdina' ? 'B' : establecimiento === 'sanpablo' ? 'SP' : 'MX'
    const last = await OC.findOne({ establecimiento }).sort({ nro_oc: -1 })
    const nro_oc = last?.nro_oc ? last.nro_oc + 1 : 1
    const nro_oc_display = `OP-${prefijo}-${String(nro_oc).padStart(3, '0')}`

    const oc = await new OC({ nro_oc, establecimiento, nro_oc_display, items, total }).save()

    // Los ítems de un mismo pedido se aplican juntos y el pedido se guarda una
    // sola vez: una compra parcial agrega un ítem, y dos guardados en paralelo
    // del mismo pedido se pisaban.
    const porPedido = new Map()
    for (const opItemb of items) {
      const clave = `${opItemb._src}-${opItemb.pedidoId}`
      if (!porPedido.has(clave)) porPedido.set(clave, [])
      porPedido.get(clave).push(opItemb)
    }
    await Promise.all(
      [...porPedido.values()].map(async (delPedido) => {
        const Model = delPedido[0]._src === 'berdina' ? BerdinaPedido : SanPabloPedido
        const pedido = await Model.findById(delPedido[0].pedidoId)
        if (!pedido) return
        delPedido.forEach((opItemb) => aplicarCompra(pedido, opItemb, nro_oc_display))
        await pedido.save()
      })
    )

    res.status(201).json(oc)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
}
