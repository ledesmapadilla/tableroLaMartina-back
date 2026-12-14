/**
 * Los campos donde se produce.
 *
 * No es una colección: son dos y no se dan de alta desde ninguna pantalla, así
 * que viven acá como una lista fija. Lo que se guarda en cada documento es la
 * clave (`caspinchango`, `san-pablo`), que además es lo que va en la URL.
 *
 * Para sumar uno alcanza con agregarlo acá y en la pantalla de
 * establecimientos del front.
 */
// El nombre es el que se lee en pantalla: Berdina y Caspinchango son el mismo
// lugar y el 19/09/2026 se unificó en Berdina, que es como le dicen Compras
// (la B de los pedidos) y Mantenimiento. La clave quedó como estaba: está
// guardada en cada documento y en las URLs. La copia del front, que es la que
// se muestra, está en TableroFront/src/utils/establecimientos.js.
export const ESTABLECIMIENTOS = [
  { clave: "caspinchango", nombre: "Berdina" },
  { clave: "san-pablo", nombre: "San Pablo" },
];

export const CLAVES = ESTABLECIMIENTOS.map((e) => e.clave);

// El que se asume cuando no viene: es el único que existía antes de separar
// los campos, así que todo lo cargado hasta ahora es de acá.
export const POR_DEFECTO = "caspinchango";

// Campo listo para meter en cualquier schema que se separe por establecimiento.
//
// Sin índice propio desde el 14/12/2026: todas las colecciones que lo usan
// tienen un índice compuesto que empieza por establecimiento, y ese ya sirve
// para buscar solo por campo. Si una colección nueva lo usa sin un índice así,
// que lo declare ella.
export const campoEstablecimiento = {
  type: String,
  enum: CLAVES,
  required: true,
  default: POR_DEFECTO,
};
