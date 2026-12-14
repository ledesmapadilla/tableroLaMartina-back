import { Router } from "express";
import { getAll, getResumen } from "../controllers/registro.controller.js";

const router = Router();

router.get("/", getAll);
router.get("/resumen", getResumen);

export default router;
