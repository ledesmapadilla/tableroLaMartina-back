import { Router } from 'express'
import { getAll, getByDisplay, crear, proveedoresPorItem } from '../controllers/op.controller.js'

const router = Router()
router.get('/', getAll)
router.get('/proveedores-por-item', proveedoresPorItem)
router.get('/by-display/:display', getByDisplay)
router.post('/', crear)

export default router
