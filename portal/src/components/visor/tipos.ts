import type Layer from "ol/layer/Layer";
import type { Extent } from "ol/extent";
import type { CapaNodo } from "@/lib/config";

// Una capa superpuesta del visor: del nodo, de un WMS externo o de un archivo del usuario
export type CapaVisor = {
  id: string;
  titulo: string;
  grupo: string;
  origen: "nodo" | "catalogo" | "wms" | "archivo"; // catalogo: capas temáticas de IDERA
  capa: Layer;
  visible: boolean;
  opacidad: number; // 0 a 1
  extension?: Extent; // EPSG:3857, para "zoom a la capa"
  leyenda?: string; // URL de GetLegendGraphic (capas externas)
  color?: string; // capas de archivo
  nodo?: CapaNodo; // configuración propia (ficha de consulta y símbolo)
  resumen?: string; // descripción de la capa
  consultable?: boolean; // false: el servicio no devuelve datos en JSON
  exportable?: boolean; // false: el servicio no permite CORS y bloquea la captura
  wfs?: boolean; // capas del catálogo: se pueden descargar por WFS para el análisis geográfico
  capaWfs?: string; // nombre de la capa en el WFS, si no es el mismo que en el WMS
  enNodo?: boolean; // capa nacional servida desde la copia del nodo (recortada al Chubut)
  filtro?: string[]; // valores elegidos del filtro de la capa (nodo.filtro)
  localidades?: string[]; // localidades elegidas (nodo.filtroLocalidad); vacío: todas
  rubros?: string[]; // rubros elegidos (nodo.filtroRubro); vacío: todos
  proceso?: string; // capas de resultado del análisis geográfico: proceso que las generó
  fija?: boolean; // capa vectorial propia del visor (alertas del SMN): no se quita ni se le cambia el color
};

// Opción de los filtros con buscador (localidades, rubros)
export type OpcionFiltro = { nombre: string; detalle?: string; cantidad: number };

// Localidad con proveedores, para el filtro por localidad (coordenada en EPSG:3857)
export type Localidad = { nombre: string; departamento: string; provincia: string; cantidad: number; coordenada: number[] };

// Cómo se nombra una localidad en el filtro y en la URL (?localidad=): las del Chubut solo por su nombre y
// las de otras provincias con la provincia entre paréntesis, porque hay nombres repetidos ("Rawson" está en
// el Chubut y en San Juan; "Las Heras", en Mendoza y en Santa Cruz)
export const claveLocalidad = (l: { nombre: string; provincia: string }) => (l.provincia === "Chubut" ? l.nombre : `${l.nombre} (${l.provincia})`);

export function leerClaveLocalidad(clave: string) {
  const m = /^(.*) \(([^()]+)\)$/.exec(clave);
  return m ? { nombre: m[1], provincia: m[2] } : { nombre: clave, provincia: "Chubut" };
}

export type Panel = "capas" | "base" | "agregar" | "analisis" | "ayuda" | "accesibilidad";

export type Modo =
  | "medir-distancia"
  | "medir-area"
  | "dibujar-punto"
  | "dibujar-linea"
  | "dibujar-poligono"
  | "dibujar-rectangulo"
  | "dibujar-circulo"
  | "dibujar-texto"
  | "editar"
  | "borrar";

// Orden de dibujo de las capas
// areas: capas del nodo de áreas coloreadas (población), debajo de los puntos del catálogo y de los proveedores
export const Z = { base: 0, mascara: 2, areas: 3, catalogo: 5, superpuesta: 10, resultado: 20, grilla: 40, dibujo: 50, resaltado: 60 } as const;

// Filtros activos de una capa del nodo, para que se vea en el análisis y en la impresión qué proveedores son
export function detalleFiltro(c?: CapaVisor) {
  if (!c?.nodo) return "";
  const partes: string[] = [];
  if (c.nodo.filtro && c.filtro && c.filtro.length < c.nodo.filtro.opciones.length)
    partes.push(c.nodo.filtro.opciones.filter((o) => c.filtro!.includes(o.valor)).map((o) => o.etiqueta.toLowerCase()).join(" y ") || "ninguno");
  if (c.rubros?.length) partes.push(c.rubros.length === 1 ? `rubro ${c.rubros[0].toLowerCase()}` : `${c.rubros.length} rubros`);
  if (c.localidades?.length) partes.push(c.localidades.length === 1 ? c.localidades[0] : `${c.localidades.length} localidades`);
  return partes.length ? ` (${partes.join(", ")})` : "";
}
