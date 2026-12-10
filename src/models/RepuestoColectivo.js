import { Schema, model } from "mongoose";

// Una alternativa de un filtro: la marca y su código.
const AlternativaSchema = new Schema(
  {
    marca: { type: String, trim: true, default: "" },
    codigo: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

// Los repuestos de cada colectivo, igual que RepuestoTractor (10/12/2026):
// los filtros, con hasta 3 marcas posibles cada uno. Va aparte del alta. En
// la pantalla se agrupan los que tienen los mismos filtros.
const RepuestoColectivoSchema = new Schema(
  {
    colectivo: { type: Schema.Types.ObjectId, ref: "Colectivo", required: true, unique: true },
    filtroAire: { type: [AlternativaSchema], default: [] },
    filtroCombustible: { type: [AlternativaSchema], default: [] },
    filtroTrampaAgua: { type: [AlternativaSchema], default: [] },
    filtroAceite: { type: [AlternativaSchema], default: [] },
    observaciones: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

export default model("RepuestoColectivo", RepuestoColectivoSchema);
