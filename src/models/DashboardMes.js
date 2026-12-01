import { Schema, model } from "mongoose";

/**
 * Un mes ya calculado de los gráficos de Mantenimiento del Dashboard
 * (30/11/2026). Se guarda para no reconstruir los meses cerrados cada vez.
 *
 * `firma` resume los datos con los que se calculó (cuántos registros había
 * hasta el día de corte y cuándo se tocó el último, en cada colección que
 * usa la cuenta). Si alguien carga, corrige o borra algo de ese mes, la
 * firma cambia y el mes se vuelve a calcular. Ver dashboard.controller.js.
 */
const DashboardMesSchema = new Schema(
  {
    anio: { type: Number, required: true },
    mes: { type: Number, required: true }, // 1 a 12
    corte: { type: String, required: true }, // "AAAA-MM-DD"
    firma: { type: String, required: true },
    datos: {
      tractores: { type: Schema.Types.Mixed, default: null },
      camionetas: { type: Schema.Types.Mixed, default: null },
      colectivos: { type: Schema.Types.Mixed, default: null },
    },
  },
  { timestamps: true }
);

DashboardMesSchema.index({ anio: 1, mes: 1 }, { unique: true });

export default model("DashboardMes", DashboardMesSchema);
