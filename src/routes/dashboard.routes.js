import { Router } from "express";
import { mantenimientoMensual } from "../controllers/dashboard.controller.js";
import { comprasResumen } from "../controllers/dashboardCompras.controller.js";
import { produccionResumen } from "../controllers/dashboardProduccion.controller.js";

// El Dashboard de la página principal (30/11/2026): solo lecturas.
const router = Router();

router.get("/mantenimiento-mensual", mantenimientoMensual);
router.get("/compras", comprasResumen);
router.get("/produccion", produccionResumen);

export default router;
