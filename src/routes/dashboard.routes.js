import { Router } from "express";
import { mantenimientoMensual } from "../controllers/dashboard.controller.js";

// El Dashboard de la página principal (30/11/2026): solo lecturas.
const router = Router();

router.get("/mantenimiento-mensual", mantenimientoMensual);

export default router;
