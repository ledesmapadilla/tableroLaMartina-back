import { Router } from "express";
import { getAll } from "../controllers/filtrosCc.controller.js";

// Solo lectura: los filtros se cargan en Tractores y Colectivos › Repuestos.
const router = Router();

router.get("/", getAll);

export default router;
