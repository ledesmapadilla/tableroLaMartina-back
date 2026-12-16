import { Router } from "express";
import { getAll, getPendientesIds, getParadosIds, getById, getPorTractor, getManitouPorTractor, crear, actualizar, eliminar } from "../controllers/trabajostractor.controller.js";

const router = Router();

router.get("/", getAll);
router.get("/pendientes/ids", getPendientesIds);
router.get("/parados/ids", getParadosIds);
router.get("/tractor/:tractorId", getPorTractor);
// Las reparaciones de la Manitou en Reparaciones San Pablo (16/12/2026).
router.get("/tractor/:tractorId/manitou", getManitouPorTractor);
router.get("/:id", getById);
router.post("/", crear);
router.put("/:id", actualizar);
router.delete("/:id", eliminar);

export default router;
