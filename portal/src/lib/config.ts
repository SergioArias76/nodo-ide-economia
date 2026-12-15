// Rutas públicas (las resuelve Nginx en el mismo dominio que el portal)
export const PUBLIC_GEOSERVER = "/geoserver";
export const PUBLIC_GEONETWORK = "/geonetwork";

export const WORKSPACE = "economia";

type Valor = string | number | null | undefined;

export type Campo = {
  atributo: string;
  etiqueta: string;
  formato?: (v: Valor) => string;
  lista?: boolean; // valores separados por " | "
};

export type CapaNodo = {
  nombre: string;
  titulo: string;
  grupo: string; // sección del panel de capas
  atributoTitulo: string; // atributo que encabeza la ficha de consulta
  nota?: string; // aclaración breve en el panel de capas
  aproximadas?: string; // leyenda de los elementos sin relleno (ubicación aproximada), si la capa los distingue
  // Símbolo de la leyenda: debe coincidir con el estilo de geoserver/estilos/<capa>.sld. Con clases, la
  // capa es de áreas coloreadas por un valor (titulo dice cuál) y la leyenda las lista al prenderla
  simbolo: { color: string; proporcional?: boolean; clases?: { titulo: string; valores: Clase[] } };
  apagada?: boolean; // arranca sin mostrarse (las de áreas taparían el mapa)
  // Filtro por valores de un atributo (casillas en el panel; se aplica con CQL_FILTER de GeoServer)
  filtro?: { atributo: string; opciones: { valor: string; etiqueta: string; color: string; icono?: string }[] };
  // Filtro por localidad (buscador en el panel; CQL_FILTER sobre el atributo "localidad"). La lista
  // sale por WFS de esta capa (localidad, departamento, provincia, cant_proveedores y punto)
  filtroLocalidad?: string;
  // Filtro por rubro (buscador en el panel; CQL_FILTER sobre "rubros", valores separados por " | "). La
  // lista sale por WFS de esta tabla (rubro, cant_proveedores)
  filtroRubro?: string;
  campos: Campo[];
};

export const PRECISION: Record<string, string> = {
  calle_altura: "Calle y altura",
  calle_altura_interpolada: "Calle y altura (interpolada)",
  calle_altura_sin_validar: "Calle y altura (sin validar)",
  calle_sin_altura: "Calle sin altura",
  barrio: "Barrio",
  proveedor: "Marcado por el proveedor",
  esquina: "Esquina",
  localidad: "Centro de la localidad",
  provincia: "Provincia",
  manual: "Marcada a mano en el mapa",
};

// Precisiones que ubican el domicilio en su lugar; las demás son aproximadas (en el mapa, sin relleno)
export const PRECISIONES_EXACTAS = ["calle_altura", "proveedor", "manual"];
const precisionDe = (v: Valor) => {
  const p = String(v ?? "");
  const nombre = PRECISION[p] ?? p;
  return PRECISIONES_EXACTAS.includes(p) ? nombre : `Aproximada: ${nombre.charAt(0).toLowerCase()}${nombre.slice(1)}`;
};

const cuit = (v: Valor) => {
  const s = String(v ?? "");
  return /^\d{11}$/.test(s) ? `${s.slice(0, 2)}-${s.slice(2, 10)}-${s.slice(10)}` : s;
};
const entero = (v: Valor) => (v == null ? "" : Number(v).toLocaleString("es-AR"));
const decimal = (v: Valor) => (v == null ? "" : Number(v).toLocaleString("es-AR", { maximumFractionDigits: 1 }));
const porcentaje = (v: Valor) => (v == null ? "" : `${Number(v) > 0 ? "+" : ""}${decimal(v)} %`);

export type Clase = { color: string; etiqueta: string };
// Mismas clases y colores que scripts/generar-estilos-poblacion.mjs (los SLD de GeoServer)
const CLASES_DENSIDAD: Clase[] = [
  { color: "#e3eff3", etiqueta: "Menos de 1" },
  { color: "#a9cdd9", etiqueta: "De 1 a 5" },
  { color: "#5894a7", etiqueta: "De 5 a 15" },
  { color: "#21708c", etiqueta: "15 o más" },
];
const CLASES_PROVEEDORES_10MIL: Clase[] = [
  { color: "#ffe5d9", etiqueta: "Menos de 75" },
  { color: "#ffb48f", etiqueta: "De 75 a 150" },
  { color: "#ff682c", etiqueta: "De 150 a 250" },
  { color: "#c7471a", etiqueta: "250 o más" },
];
const FUENTE_CENSO = "INDEC, Censo 2022";

// Capas del nodo que muestra el visor. Agregar aquí a medida que se publiquen en GeoServer.
export const CAPAS_NODO: CapaNodo[] = [
  {
    nombre: `${WORKSPACE}:proveedores_por_localidad`,
    titulo: "Proveedores por localidad",
    grupo: "Proveedores del Estado",
    atributoTitulo: "localidad",
    simbolo: { color: "#21708c", proporcional: true },
    campos: [
      { atributo: "departamento", etiqueta: "Departamento" },
      { atributo: "provincia", etiqueta: "Provincia" },
      { atributo: "cant_proveedores", etiqueta: "Proveedores", formato: entero },
      { atributo: "cant_juridicas", etiqueta: "Personas jurídicas", formato: entero },
      { atributo: "cant_fisicas", etiqueta: "Personas físicas", formato: entero },
    ],
  },
  {
    nombre: `${WORKSPACE}:proveedores_radicacion`,
    titulo: "Proveedores",
    grupo: "Proveedores del Estado",
    atributoTitulo: "entidad",
    nota: "Puntos de lejos; íconos al acercar el mapa",
    aproximadas: "Sin relleno: ubicación aproximada (sin la altura exacta del domicilio)",
    simbolo: { color: "#ff682c" },
    filtroLocalidad: `${WORKSPACE}:proveedores_por_localidad`,
    filtroRubro: `${WORKSPACE}:proveedores_rubros`,
    filtro: {
      atributo: "tipo_persona",
      opciones: [
        { valor: "juridica", etiqueta: "Personas jurídicas", color: "#ff682c", icono: "edificio" },
        { valor: "fisica", etiqueta: "Personas físicas", color: "#5894a7", icono: "persona" },
      ],
    },
    campos: [
      { atributo: "tipo_persona", etiqueta: "Tipo de persona", formato: (v) => (v === "fisica" ? "Persona física" : v === "juridica" ? "Persona jurídica" : String(v ?? "")) },
      { atributo: "cuit", etiqueta: "CUIT", formato: cuit },
      { atributo: "domicilio", etiqueta: "Domicilio" },
      { atributo: "rubros", etiqueta: "Rubros", lista: true },
      { atributo: "localidad", etiqueta: "Localidad" },
      { atributo: "departamento", etiqueta: "Departamento" },
      { atributo: "precision", etiqueta: "Ubicación", formato: precisionDe },
      { atributo: "fuente_datos", etiqueta: "Fuente de los datos" },
    ],
  },
  {
    nombre: `${WORKSPACE}:poblacion_gobierno_local`,
    titulo: "Proveedores por habitante (gobiernos locales)",
    grupo: "Población",
    atributoTitulo: "gobierno_local",
    nota: `Municipios, comisiones de fomento y comunas. ${FUENTE_CENSO}`,
    apagada: true,
    simbolo: { color: "#ff682c", clases: { titulo: "Proveedores cada 10.000 habitantes", valores: CLASES_PROVEEDORES_10MIL } },
    campos: [
      { atributo: "tipo", etiqueta: "Tipo" },
      { atributo: "categoria", etiqueta: "Categoría (sigla del INDEC)" },
      { atributo: "codigo", etiqueta: "Código INDEC" },
      { atributo: "poblacion", etiqueta: "Población (2022)", formato: entero },
      { atributo: "viviendas", etiqueta: "Viviendas", formato: entero },
      { atributo: "superficie_km2", etiqueta: "Superficie del ejido (km²)", formato: decimal },
      { atributo: "densidad", etiqueta: "Habitantes por km²", formato: decimal },
      { atributo: "cant_proveedores", etiqueta: "Proveedores", formato: entero },
      { atributo: "proveedores_10mil", etiqueta: "Proveedores cada 10.000 habitantes", formato: decimal },
    ],
  },
  {
    nombre: `${WORKSPACE}:poblacion_departamento`,
    titulo: "Población por departamento",
    grupo: "Población",
    atributoTitulo: "departamento",
    nota: FUENTE_CENSO,
    apagada: true,
    simbolo: { color: "#21708c", clases: { titulo: "Habitantes por km²", valores: CLASES_DENSIDAD } },
    campos: [
      { atributo: "poblacion_2022", etiqueta: "Población (2022)", formato: entero },
      { atributo: "poblacion_2010", etiqueta: "Población (2010)", formato: entero },
      { atributo: "variacion", etiqueta: "Variación 2010-2022 (habitantes)", formato: entero },
      { atributo: "variacion_pct", etiqueta: "Variación 2010-2022", formato: porcentaje },
      { atributo: "superficie_km2", etiqueta: "Superficie (km²)", formato: decimal },
      { atributo: "densidad", etiqueta: "Habitantes por km²", formato: decimal },
      { atributo: "cant_proveedores", etiqueta: "Proveedores", formato: entero },
      { atributo: "proveedores_10mil", etiqueta: "Proveedores cada 10.000 habitantes", formato: decimal },
      { atributo: "codigo", etiqueta: "Código INDEC" },
    ],
  },
];

// Mapas base. Argenmap (IGN) es el recomendado por IDERA; por decisión del área se abre con OpenStreetMap.
const IGN = (capa: string) =>
  `https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/${capa}@EPSG%3A3857@png/{z}/{x}/{-y}.png`;
const ATRIBUCION_IGN = '<a href="https://www.ign.gob.ar/">Instituto Geográfico Nacional</a>';

export type MapaBase = { id: string; titulo: string; url: string; atribucion: string };

export const MAPAS_BASE: MapaBase[] = [
  { id: "argenmap", titulo: "Argenmap", url: IGN("capabaseargenmap"), atribucion: ATRIBUCION_IGN },
  { id: "gris", titulo: "Argenmap gris", url: IGN("mapabase_gris"), atribucion: ATRIBUCION_IGN },
  { id: "oscuro", titulo: "Argenmap oscuro", url: IGN("argenmap_oscuro"), atribucion: ATRIBUCION_IGN },
  {
    id: "osm",
    titulo: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    atribucion: '© <a href="https://www.openstreetmap.org/copyright">colaboradores de OpenStreetMap</a>',
  },
];

export const BASE_INICIAL = "osm";

// Opción del selector para ver las capas sin mapa base (en la URL: ?base=ninguno)
export const SIN_BASE = "ninguno";

// Tesela de muestra (zoom 5, centro de Chubut) para la miniatura del selector
export const miniatura = (b: MapaBase) =>
  b.url.replace("{z}", "5").replace("{x}", "9").replace("{-y}", "11").replace("{y}", "20");

// Cada tema de capas toma una franja del isotipo (sol, meseta, mar) y un ícono (Lucide, mapeado en
// components/visor/ui.tsx). El color identifica el tema en el panel y en las fichas de consulta.
// "sobre": color del ícono encima de la franja (blanco en todas, como pide la marca)
export type Tema = { color: string; icono: string; sobre: string };

export const TEMAS: Record<string, Tema> = {
  "Proveedores del Estado": { color: "var(--meseta-2)", icono: "proveedores", sobre: "#ffffff" },
  "Industria y Servicios": { color: "var(--meseta)", icono: "industria", sobre: "#ffffff" },
  "Geografía social": { color: "var(--sol-2)", icono: "social", sobre: "#ffffff" },
  "Defensa y Seguridad": { color: "var(--sol-2)", icono: "seguridad", sobre: "#ffffff" },
  "Clima y meteorología": { color: "var(--sol)", icono: "clima", sobre: "#ffffff" },
  "Biota": { color: "var(--meseta)", icono: "biota", sobre: "#ffffff" },
  "Geografía física": { color: "var(--meseta)", icono: "fisica", sobre: "#ffffff" },
  "Transporte": { color: "var(--mar)", icono: "transporte", sobre: "#ffffff" },
  "Hidrografía y oceanografía": { color: "var(--mar-2)", icono: "hidrografia", sobre: "#ffffff" },
  "Demarcación": { color: "var(--mar-2)", icono: "demarcacion", sobre: "#ffffff" },
  "Unidades geoestadísticas": { color: "var(--mar)", icono: "estadistica", sobre: "#ffffff" },
  "Emergencias y alertas": { color: "var(--sol)", icono: "emergencias", sobre: "#ffffff" },
};

export const temaDe = (grupo: string): Tema => TEMAS[grupo] ?? { color: "var(--tenue)", icono: "agregadas", sobre: "#ffffff" };

// Servicios WMS sugeridos en "Agregar capas" (deben permitir CORS)
export const WMS_SUGERIDOS = [
  { titulo: "Instituto Geográfico Nacional", url: "https://wms.ign.gob.ar/geoserver/ows" },
  { titulo: "Este nodo (Economía Chubut)", url: `${PUBLIC_GEOSERVER}/${WORKSPACE}/wms` },
];

export const SERVICIOS = [
  {
    tipo: "WMS",
    nombre: "Web Map Service",
    uso: "Mapas en imagen, para ver las capas en un SIG o en otro visor",
    url: `${PUBLIC_GEOSERVER}/${WORKSPACE}/wms?service=WMS&request=GetCapabilities`,
  },
  {
    tipo: "WFS",
    nombre: "Web Feature Service",
    uso: "Entidades vectoriales con sus atributos, para consultar y descargar (GeoJSON, Shapefile, CSV)",
    url: `${PUBLIC_GEOSERVER}/${WORKSPACE}/wfs?service=WFS&request=GetCapabilities`,
  },
  {
    tipo: "WMTS",
    nombre: "Web Map Tile Service",
    uso: "Mapas en teselas cacheadas, más rápidos para mapas base y tableros",
    url: `${PUBLIC_GEOSERVER}/gwc/service/wmts?request=GetCapabilities`,
  },
  {
    tipo: "CSW",
    nombre: "Catalogue Service for the Web",
    uso: "Catálogo de metadatos, para que la IDE provincial e IDERA lo cosechen",
    url: `${PUBLIC_GEONETWORK}/srv/spa/csw?service=CSW&request=GetCapabilities`,
  },
];

// Datos institucionales de la página de inicio. Lo que esté en null no se muestra: completar cuando
// el Ministerio lo confirme (ver docs/idera.md).
export const NODO = {
  nombre: "Nodo IDE Economía Chubut",
  area: "Área de Transparencia y Normatización de Contrataciones Públicas", // responsable del nodo
  oficina: "Oficina Provincial de Contrataciones",
  subsecretaria: "Subsecretaría de Coordinación Financiera",
  organismo: "Ministerio de Economía",
  jurisdiccion: "Provincia del Chubut",
  // Contacto: el mismo que publica el Registro de Proveedores (proveedores.chubut.gob.ar)
  correo: "registrodeproveedores@chubut.gob.ar" as string | null,
  telefono: "(0280) 4485422" as string | null,
  telefonoEnlace: "tel:+542804485422",
  horario: "Lunes a viernes de 8 a 14 h",
  direccion: null as string | null, // oficina (calle, altura, localidad): sin publicar
  // Licencia de los datos publicados. CC BY 4.0 es la que usa el portal nacional de datos abiertos
  licencia: { nombre: "Creative Commons Atribución 4.0 Internacional (CC BY 4.0)", url: "https://creativecommons.org/licenses/by/4.0/deed.es" },
};
