import { Schema, model } from "mongoose";

const TrabajoCamionetaSchema = new Schema(
  {
    camioneta:   { type: Schema.Types.ObjectId, ref: "Camioneta", required: true },
    fecha:       { type: Date, required: true },
    reparacion:  { type: String, default: "" },
    diagnostico: { type: String, default: "" },
    descripcion: { type: String, default: "" },
    // El avance de la reparación y su fecha (16/12/2026): los carga el taller
    // en la tarea. Sin valor por defecto: vacíos hasta que se guardan.
    avance:      { type: String },
    fechaAvance: { type: Date },
    parte:       { type: String, default: "" },
    prioridad:   { type: String, default: "Normal" },
    estado:      { type: String, default: "Pendiente" },
    responsable: { type: String, default: "" },
    kilometraje: { type: Schema.Types.Mixed, default: "" },
    kilometros:  { type: Schema.Types.Mixed, default: "" },
    taller:      { type: String, default: "Taller Propio" },
    nombreTaller:{ type: String, default: "" },
    observaciones: { type: String, default: "" },
    maquinaParada: { type: Boolean, default: false },
    repuestos: [{
      repuesto:     { type: String, default: "" },
      cantidad:     { type: Number, default: 1 },
      precio:       { type: Number, default: 0 },
      proveedor:    { type: String, default: "" },
      responsable:  { type: String, default: "" },
      estado:       { type: String, default: "Pedido" },
      observaciones:{ type: String, default: "" },
    }],
  },
  { timestamps: true }
);

TrabajoCamionetaSchema.index({ camioneta: 1, fecha: -1 });
TrabajoCamionetaSchema.index({ estado: 1 });
TrabajoCamionetaSchema.index({ maquinaParada: 1, estado: 1 });

export default model("TrabajoCamioneta", TrabajoCamionetaSchema);
