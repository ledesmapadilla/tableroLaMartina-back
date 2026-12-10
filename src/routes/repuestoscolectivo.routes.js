import { Router } from "express";
import { getAll, guardar, guardarVarios } from "../controllers/repuestoscolectivo.controller.js";

const router = Router();

router.get("/", getAll);
router.put("/", guardarVarios);
router.put("/:colectivoId", guardar);

export default router;
