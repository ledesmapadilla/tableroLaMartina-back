import { Router } from "express";
import { soloRoles } from "../middleware/auth.js";
import { mantenimientoMensual } from "../controllers/dashboard.controller.js";
import { comprasResumen } from "../controllers/dashboardCompras.controller.js";
import { produccionResumen } from "../controllers/dashboardProduccion.controller.js";
import { usoVercel } from "../controllers/dashboardVercel.controller.js";

// El Dashboard de la página principal (30/11/2026): solo lecturas.
const router = Router();

router.get("/mantenimiento-mensual", mantenimientoMensual);
router.get("/compras", comprasResumen);
router.get("/produccion", produccionResumen);
// Lo consumido en Vercel contra los límites del plan gratis (14/12/2026).
router.get("/vercel", soloRoles("superadmin"), usoVercel);

export default router;
