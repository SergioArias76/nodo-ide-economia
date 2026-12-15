"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Map from "ol/Map";
import View from "ol/View";
import Overlay from "ol/Overlay";
import Feature from "ol/Feature";
import Graticule from "ol/layer/Graticule";
import TileLayer from "ol/layer/Tile";
import ImageLayer from "ol/layer/Image";
import VectorLayer from "ol/layer/Vector";
import XYZ from "ol/source/XYZ";
import ImageWMS from "ol/source/ImageWMS";
import VectorSource from "ol/source/Vector";
import WMSCapabilities from "ol/format/WMSCapabilities";
import { LineString, Point, type Geometry } from "ol/geom";
import { circular } from "ol/geom/Polygon";
import { ScaleLine } from "ol/control";
import { Draw } from "ol/interaction";
import { Circle, Fill, Stroke, Style } from "ol/style";
import { fromLonLat, toLonLat, transformExtent } from "ol/proj";
import { boundingExtent, type Extent } from "ol/extent";
import type { FeatureLike } from "ol/Feature";
import "ol/ol.css";
import { Bike, Car, Check, Minus, PersonStanding, Plus, X } from "lucide-react";
import { BASE_INICIAL, CAPAS_NODO, MAPAS_BASE, PUBLIC_GEOSERVER, SIN_BASE, WORKSPACE, temaDe, type CapaNodo } from "@/lib/config";
import catalogoIdera from "@/lib/capas-idera.json";
import { ALERTAS_SMN, CAPAS_ALERTAS, COLORES_NIVEL, GRUPO_ALERTAS, leyendaAlerta } from "@/lib/capas-alertas";
import GeoJSON from "ol/format/GeoJSON";
import FichaConsulta, { type Consulta } from "./FichaConsulta";
import PanelLateral from "./PanelLateral";
import PanelCapas from "./PanelCapas";
import PanelAgregar, { type CapaWms } from "./PanelAgregar";
import { PanelAccesibilidad, PanelAyuda, PanelMapasBase, usePreferenciasAccesibilidad } from "./PanelesInfo";
import BarraHerramientas from "./BarraHerramientas";
import PanelAnalisis from "./PanelAnalisis";
import { EXTENSION_CHUBUT, LIMITE_VISTA, capaMascara, enChubut, recortarAChubut } from "./chubut";
import PanelDatos, { type EstadoDatos } from "./PanelDatos";
import { MAXIMO_DESTINOS, areaDeExtension, disolverCapa, tablaDeAtributos, trazarRecorrido, type ModoTransporte, type Proceso, type Recorrido } from "./analisis";
import { consultar, fichaNodo, hayDatoEn } from "./consulta";
import { useHerramientas } from "./useHerramientas";
import { capturaPng, imprimirPdf } from "./exportar";
import { BotonIcono, botonPrimario, botonSecundario, campo, tarjeta } from "./ui";
import { Z, claveLocalidad, detalleFiltro, leerClaveLocalidad, type CapaVisor, type Localidad, type OpcionFiltro, type Panel } from "./tipos";
import type { Lugar } from "./Buscador";

const VISTA_INICIAL = { lon: -68.5, lat: -43.7, zoom: 6 }; // Chubut
const COLORES_ARCHIVO = ["#7048e8", "#0ca678", "#d6336c", "#1c7ed6", "#f59f00"];
const corto = (nombre: string) => nombre.split(":").pop()!;

// Margen al encuadrar la ficha: deja libre la barra de herramientas (≈56px) que flota sobre el mapa
const MARGEN_FICHA = 72;

const duracion = () => (document.documentElement.hasAttribute("data-sin-animaciones") ? 0 : 400);

// El resaltado del dato consultado lleva el color de su tema (franja del isotipo)
const estiloResaltado = (f: FeatureLike) => {
  const color = (f.get("color") as string | undefined) ?? "#21708c";
  return new Style({
    image: new Circle({ radius: 11, fill: new Fill({ color: `${color}33` }), stroke: new Stroke({ color, width: 3.5 }) }),
    stroke: new Stroke({ color, width: 3.5 }),
    fill: new Fill({ color: `${color}1f` }),
  });
};

// Las franjas se definen como variables CSS; OpenLayers necesita el color resuelto
const colorDelTema = (grupo: string) => {
  const valor = temaDe(grupo).color.match(/var\((--[\w-]+)\)/);
  return (valor && getComputedStyle(document.documentElement).getPropertyValue(valor[1]).trim()) || "#21708c";
};

const estiloUbicacion = new Style({
  image: new Circle({ radius: 7, fill: new Fill({ color: "#1c7ed6" }), stroke: new Stroke({ color: "#fff", width: 2.5 }) }),
  fill: new Fill({ color: "rgba(28, 126, 214, 0.12)" }),
  stroke: new Stroke({ color: "rgba(28, 126, 214, 0.5)", width: 1 }),
});

// Área y destino marcados para el análisis geográfico
const estiloMarcaAnalisis = new Style({
  fill: new Fill({ color: "rgba(33, 112, 140, 0.08)" }),
  stroke: new Stroke({ color: "#21708c", width: 2.5, lineDash: [10, 6] }),
  image: new Circle({ radius: 8, fill: new Fill({ color: "#21708c" }), stroke: new Stroke({ color: "#fff", width: 3 }) }),
});

const GRUPO_RESULTADOS = "Resultados de análisis";
let idArchivo = 0;

// Las distancias por calles sin camino dibujado (más allá de los primeros) van en línea recta punteada
const estiloVector = (color: string) => {
  const comun = {
    fill: new Fill({ color: `${color}40` }),
    image: new Circle({ radius: 6, fill: new Fill({ color }), stroke: new Stroke({ color: "#fff", width: 1.5 }) }),
  };
  const lleno = new Style({ ...comun, stroke: new Stroke({ color, width: 2 }) });
  const punteado = new Style({ ...comun, stroke: new Stroke({ color, width: 1.5, lineDash: [6, 6] }) });
  return (f: FeatureLike) => (String(f.get("trazado") ?? "").startsWith("En línea recta") ? punteado : lleno);
};

const CLAVES_URL = ["zoom", "lat", "lng", "base", "capas", "localidad", "rubro", "encuadre", "cuit"];

const lista = (valores: string[]) => valores.map((v) => `'${v.replaceAll("'", "''")}'`).join(", ");

// Filtro CQL de GeoServer para los valores elegidos; sin filtro cuando están todos
export function cqlDe(atributo: string, elegidos: string[], total: number) {
  if (elegidos.length === total) return undefined;
  if (elegidos.length === 0) return "EXCLUDE";
  return `${atributo} IN (${lista(elegidos)})`;
}

// Un rubro dentro de "rubros" (valores separados por " | "): coincidencia exacta, no por parte del nombre
// ("CONSTRUCCION" no debe traer "SERVICIO DE CONSTRUCCION Y MANTENIMIENTO")
function cqlRubro(rubro: string) {
  const r = rubro.replaceAll("'", "''");
  return `rubros = '${r}' OR rubros LIKE '${r} | %' OR rubros LIKE '% | ${r}' OR rubros LIKE '% | ${r} | %'`;
}

// Localidades elegidas: cada una por nombre y provincia
function cqlLocalidades(claves: string[]) {
  const unaLocalidad = (clave: string) => {
    const { nombre, provincia } = leerClaveLocalidad(clave);
    return `(localidad = ${lista([nombre])} AND provincia = ${lista([provincia])})`;
  };
  return `(${claves.map(unaLocalidad).join(" OR ")})`;
}

// Filtro CQL de una capa del nodo: valores del atributo, localidades y rubros elegidos (sin elegir: todos)
function cqlCapa(c: CapaNodo, elegidos?: string[], localidades?: string[], rubros?: string[]) {
  const partes = [
    c.filtro && elegidos && cqlDe(c.filtro.atributo, elegidos, c.filtro.opciones.length),
    c.filtroLocalidad && localidades?.length ? cqlLocalidades(localidades) : undefined,
    c.filtroRubro && rubros?.length ? `(${rubros.map(cqlRubro).join(" OR ")})` : undefined,
  ].filter((p): p is string => p !== undefined);
  if (partes.includes("EXCLUDE")) return "EXCLUDE";
  return partes.length ? partes.join(" AND ") : undefined;
}

// Workspace de GeoServer con las copias de las capas nacionales recortadas al Chubut
const WS_NACIONAL = "nacional";

// Capas publicadas en un workspace del nodo, con su extensión (EPSG:3857)
async function extensionesDe(workspace: string): Promise<Record<string, Extent>> {
  const xml = await (await fetch(`${PUBLIC_GEOSERVER}/${workspace}/wms?service=WMS&request=GetCapabilities&version=1.3.0`)).text();
  const extensiones: Record<string, Extent> = {};
  const recorrer = (c: { Name?: string; EX_GeographicBoundingBox?: Extent; Layer?: unknown[] }) => {
    if (c.Name && c.EX_GeographicBoundingBox) extensiones[corto(c.Name)] = transformExtent(c.EX_GeographicBoundingBox, "EPSG:4326", "EPSG:3857");
    (c.Layer as (typeof c)[] | undefined)?.forEach(recorrer);
  };
  recorrer(new WMSCapabilities().read(xml).Capability.Layer);
  return extensiones;
}

// Localidades con proveedores (WFS de la capa de conteo), ordenadas por nombre
async function cargarLocalidades(capa: string): Promise<Localidad[]> {
  const q = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    typeNames: capa,
    propertyName: "localidad,departamento,provincia,cant_proveedores,geom",
    srsName: "EPSG:3857",
    outputFormat: "application/json",
  });
  const datos = await (await fetch(`${PUBLIC_GEOSERVER}/${WORKSPACE}/wfs?${q}`)).json();
  return (datos.features as { properties: Record<string, string | number>; geometry: { coordinates: number[] } }[])
    .filter((f) => f.properties.localidad && f.geometry)
    .map((f) => ({
      nombre: String(f.properties.localidad),
      departamento: String(f.properties.departamento ?? ""),
      provincia: String(f.properties.provincia ?? ""),
      cantidad: Number(f.properties.cant_proveedores),
      coordenada: f.geometry.coordinates,
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

// Rubros con proveedores (tabla de rubros por WFS), de más a menos proveedores
async function cargarRubros(capa: string): Promise<OpcionFiltro[]> {
  const q = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    typeNames: capa,
    propertyName: "rubro,cant_proveedores",
    outputFormat: "application/json",
  });
  const datos = await (await fetch(`${PUBLIC_GEOSERVER}/${WORKSPACE}/wfs?${q}`)).json();
  return (datos.features as { properties: { rubro: string; cant_proveedores: number } }[])
    .map((f) => ({ nombre: f.properties.rubro, cantidad: Number(f.properties.cant_proveedores) }))
    .sort((a, b) => b.cantidad - a.cantidad);
}

// Vista y capas compartibles por URL: ?zoom=&lat=&lng=&base=&capas=&localidad=&rubro= (rubros separados por "|":
// llevan comas en el nombre)
function leerUrl(consulta: string) {
  const q = new URLSearchParams(consulta);
  const num = (k: string, defecto: number) => (q.has(k) && !isNaN(Number(q.get(k))) ? Number(q.get(k)) : defecto);
  return {
    conVista: q.has("zoom") && q.has("lat") && q.has("lng"), // sin vista en la URL se encuadra la provincia
    zoom: num("zoom", VISTA_INICIAL.zoom),
    lat: num("lat", VISTA_INICIAL.lat),
    lon: num("lng", VISTA_INICIAL.lon),
    base: [...MAPAS_BASE.map((b) => b.id), SIN_BASE].includes(q.get("base")!) ? q.get("base")! : BASE_INICIAL,
    capas: q.has("capas") ? q.get("capas")!.split(",").filter(Boolean) : null,
    localidades: q.get("localidad")?.split(",").filter(Boolean) ?? [],
    rubros: q.get("rubro")?.split("|").filter(Boolean) ?? [],
    // Desde el buscador de inicio: recuadro a encuadrar (oeste,sur,este,norte) y proveedor a mostrar
    encuadre: (() => {
      const e = q.get("encuadre")?.split(",").map(Number);
      return e?.length === 4 && e.every((n) => !isNaN(n)) ? (e as Extent) : null;
    })(),
    cuit: /^\d{11}$/.test(q.get("cuit") ?? "") ? q.get("cuit") : null,
    // Filtros de capas: un parámetro por atributo, con los valores elegidos (?tipo_persona=juridica)
    filtros: Object.fromEntries([...q.entries()].filter(([k]) => !CLAVES_URL.includes(k))),
  };
}

// Alertas del SMN: color del nivel (amarillo, naranja, rojo), con el borde más marcado
const estilosNivel: Record<string, Style> = {};
const estiloAlerta = (f: FeatureLike) => {
  const color = COLORES_NIVEL[f.get("nivel") as string] ?? COLORES_NIVEL.Amarillo;
  return (estilosNivel[color] ??= new Style({ fill: new Fill({ color: `${color}38` }), stroke: new Stroke({ color, width: 2.5 }) }));
};

// Emergencias y alertas (lib/capas-alertas.ts), apagadas al inicio: las alertas del SMN, vectoriales, y los
// mapas de incendios e inundaciones de Copernicus, por WMS
function capasAlertas(activas: string[] | null): CapaVisor[] {
  const smnVisible = activas?.includes(ALERTAS_SMN.id) ?? false;
  const smn: CapaVisor = {
    id: ALERTAS_SMN.id,
    titulo: ALERTAS_SMN.titulo,
    grupo: GRUPO_ALERTAS,
    origen: "archivo",
    fija: true,
    visible: smnVisible,
    opacidad: 1,
    resumen: ALERTAS_SMN.resumen,
    color: COLORES_NIVEL.Naranja,
    capa: recortarAChubut(
      new VectorLayer({
        visible: smnVisible,
        zIndex: Z.catalogo,
        source: new VectorSource({ url: ALERTAS_SMN.url, format: new GeoJSON() }),
        style: estiloAlerta,
      }),
    ),
  };
  const wms = CAPAS_ALERTAS.map((c): CapaVisor => {
    const visible = activas?.includes(c.id) ?? false;
    return {
      id: c.id,
      titulo: c.titulo,
      grupo: GRUPO_ALERTAS,
      origen: "catalogo",
      visible,
      opacidad: c.id === "peligro_de_incendio" ? 0.6 : 1,
      resumen: c.resumen,
      consultable: false,
      exportable: true,
      wfs: false,
      leyenda: leyendaAlerta(c),
      capa: recortarAChubut(
        new ImageLayer({
          visible,
          opacity: c.id === "peligro_de_incendio" ? 0.6 : 1,
          zIndex: Z.catalogo,
          source: new ImageWMS({ url: c.url, params: { LAYERS: c.capa }, crossOrigin: "anonymous" }),
        }),
      ),
    };
  });
  return [smn, ...wms];
}

// Capas temáticas nacionales del catálogo de IDERA (scripts/actualizar-capas-idera.mjs), apagadas al inicio
function capasCatalogo(activas: string[] | null): CapaVisor[] {
  return catalogoIdera.capas.map((c) => {
    const visible = activas?.includes(c.id) ?? false;
    return {
      id: c.id,
      titulo: c.titulo,
      grupo: c.grupo,
      origen: "catalogo",
      visible,
      opacidad: 1,
      resumen: c.resumen,
      consultable: c.consultable,
      exportable: c.cors,
      wfs: c.wfs,
      capaWfs: c.capaWfs,
      leyenda: `${c.url}?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image/png&layer=${encodeURIComponent(c.capa)}`,
      capa: recortarAChubut(new ImageLayer({
        visible,
        zIndex: Z.catalogo,
        // crossOrigin solo si el servicio lo permite: si no, la imagen no cargaría
        source: new ImageWMS({ url: c.url, params: { LAYERS: c.capa }, crossOrigin: c.cors ? "anonymous" : undefined }),
      })),
    };
  });
}

// Mapa, capas y overlays: se crean una vez, antes del primer render
function crearMapa(consulta: string) {
  const inicial = leerUrl(consulta);
  const nodoPopup = document.createElement("div");
  const nodoTexto = document.createElement("div");
  const nodoViaje = document.createElement("div");
  const bases: Record<string, TileLayer<XYZ>> = {};
  const resaltado = new VectorSource();
  const ubicacion = new VectorSource();
  const marcaAnalisis = new VectorSource();
  const capaMarcas = new VectorLayer({ source: marcaAnalisis, style: estiloMarcaAnalisis, zIndex: Z.dibujo });
  const nodo: CapaVisor[] = CAPAS_NODO.map((c) => {
    const visible = inicial.capas ? inicial.capas.includes(corto(c.nombre)) : !c.apagada;
    const todos = c.filtro?.opciones.map((o) => o.valor) ?? [];
    const enUrl = c.filtro && inicial.filtros[c.filtro.atributo]?.split(",").filter((v) => todos.includes(v));
    const filtro = c.filtro ? (enUrl ?? todos) : undefined;
    const localidades = c.filtroLocalidad ? inicial.localidades : undefined;
    const rubros = c.filtroRubro ? inicial.rubros : undefined;
    return {
      id: c.nombre,
      titulo: c.titulo,
      grupo: c.grupo,
      origen: "nodo",
      visible,
      opacidad: 1,
      nodo: c,
      filtro,
      localidades,
      rubros,
      // Imagen única (no teselas): GeoServer no corta las etiquetas en los bordes. Sin recorte al Chubut:
      // los proveedores del Estado provincial están en todo el país
      capa: new ImageLayer({
        visible,
        zIndex: c.simbolo.clases ? Z.areas : Z.superpuesta,
        source: new ImageWMS({
          url: `${PUBLIC_GEOSERVER}/wms`,
          params: { LAYERS: c.nombre, CQL_FILTER: cqlCapa(c, filtro, localidades, rubros) },
          serverType: "geoserver",
          crossOrigin: "anonymous",
        }),
      }),
    };
  });

  const catalogo = [...capasAlertas(inicial.capas), ...capasCatalogo(inicial.capas)];

  const popup = new Overlay({
    element: nodoPopup,
    positioning: "bottom-center",
    offset: [0, -14],
    autoPan: { animation: { duration: 250 }, margin: MARGEN_FICHA },
  });
  const editor = new Overlay({ element: nodoTexto, positioning: "bottom-center", offset: [0, -8] });
  // Ícono del modo de viaje que recorre el camino por calles elegido en la tabla de datos
  const viaje = new Overlay({ element: nodoViaje, positioning: "center-center", stopEvent: false });

  const mapa = new Map({
    controls: [],
    layers: [
      ...MAPAS_BASE.map((b) => {
        const capa = new TileLayer({
          visible: b.id === inicial.base,
          zIndex: Z.base,
          source: new XYZ({ url: b.url, attributions: b.atribucion, crossOrigin: "anonymous" }),
        });
        bases[b.id] = capa;
        return capa;
      }),
      capaMascara(Z.mascara),
      ...nodo.map((c) => c.capa),
      ...catalogo.map((c) => c.capa),
      new VectorLayer({ source: ubicacion, style: estiloUbicacion, zIndex: Z.resaltado }),
      capaMarcas,
      new VectorLayer({ source: resaltado, style: estiloResaltado, zIndex: Z.resaltado }),
    ],
    overlays: [popup, editor, viaje],
    // El centro del mapa queda dentro de la Argentina continental (los proveedores están en todo el país)
    view: new View({
      center: fromLonLat([inicial.lon, inicial.lat]),
      zoom: inicial.zoom,
      maxZoom: 20,
      minZoom: 4,
      extent: LIMITE_VISTA,
      constrainOnlyCenter: true,
    }),
  });

  return { mapa, nodo, catalogo, inicial, bases, popup, editor, viaje, resaltado, ubicacion, marcaAnalisis, capaMarcas, nodoPopup, nodoTexto, nodoViaje };
}

// parametros: los de la dirección con la que se abrió (solo cuentan al abrir)
export default function Visor({ parametros }: { parametros: string }) {
  usePreferenciasAccesibilidad();
  const raiz = useRef<HTMLDivElement>(null);
  const contenedor = useRef<HTMLDivElement>(null);
  const escalaRef = useRef<HTMLDivElement>(null);
  const [v] = useState(() => crearMapa(parametros));
  const { mapa, inicial, bases, popup, editor, viaje, resaltado, ubicacion, marcaAnalisis, capaMarcas } = v;
  const [capas, setCapas] = useState<CapaVisor[]>(() => [...v.nodo, ...v.catalogo]);
  const [base, setBase] = useState(inicial.base);
  const [panel, setPanel] = useState<Panel | null>(() => (window.innerWidth < 640 ? null : "capas"));
  const [zoom, setZoom] = useState(inicial.zoom);
  const [cursor, setCursor] = useState<number[] | null>(null);
  const [grilla, setGrilla] = useState<Graticule | null>(null);
  const [pantallaCompleta, setPantallaCompleta] = useState(false);
  const [ubicando, setUbicando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [localidades, setLocalidades] = useState<Localidad[]>([]);
  const [rubros, setRubros] = useState<OpcionFiltro[]>([]);
  const [datos, setDatos] = useState<EstadoDatos | null>(null); // panel de datos (derecha)
  const [datosAmpliado, setDatosAmpliado] = useState(false);

  // Alertas del SMN: el título dice cuántas hay vigentes y la capa se vuelve a pedir cada 10 minutos
  useEffect(() => {
    const capa = v.catalogo.find((c) => c.id === ALERTAS_SMN.id)?.capa;
    const fuente = capa?.getSource() as VectorSource | undefined;
    if (!fuente) return;
    const titular = (detalle: string) =>
      setCapas((actuales) => actuales.map((c) => (c.id === ALERTAS_SMN.id ? { ...c, titulo: `${ALERTAS_SMN.titulo} (${detalle})` } : c)));
    const alCargar = () => {
      const n = new Set(fuente.getFeatures().map((f) => f.get("documento_cap"))).size;
      titular(n === 0 ? "sin alertas vigentes" : n === 1 ? "1 vigente" : `${n} vigentes`);
    };
    const alFallar = () => titular("no disponible");
    fuente.on("featuresloadend", alCargar);
    fuente.on("featuresloaderror", alFallar);
    const cada = setInterval(() => fuente.refresh(), 10 * 60_000);
    return () => {
      clearInterval(cada);
      fuente.un("featuresloadend", alCargar);
      fuente.un("featuresloaderror", alFallar);
    };
  }, [v]);
  const herramientas = useHerramientas(mapa);

  // Análisis geográfico: el panel pide un área o un punto y el visor lo dibuja
  const [captura, setCaptura] = useState<"Polygon" | "Point" | null>(null);
  const alCapturar = useRef<((g: Geometry[] | null) => void) | null>(null);
  const capturados = useRef<Feature[]>([]); // destinos marcados en esta captura
  const [maximoCaptura, setMaximoCaptura] = useState(MAXIMO_DESTINOS); // con uno solo, el primer clic alcanza
  const [cantidadCapturada, setCantidadCapturada] = useState(0);
  const finCaptura = useRef(0); // el clic que cierra el dibujo no debe abrir la ficha de consulta

  // Consulta por clic
  const [consulta, setConsulta] = useState<Consulta | null>(null);
  const [geometrias, setGeometrias] = useState<(Geometry | undefined)[]>([]);
  const [indice, setIndice] = useState(0);
  const [reinicioAnalisis, setReinicioAnalisis] = useState(0); // Limpiar el visor: cambia la key del análisis y del buscador para vaciarlos
  const ultimaConsulta = useRef(0);

  // Los manejadores de eventos del mapa leen el estado actual por refs
  const capasRef = useRef(capas);
  const modoRef = useRef<string | null>(herramientas.modo);
  useEffect(() => {
    capasRef.current = capas;
    modoRef.current = herramientas.modo ?? captura; // mientras se dibuja, el clic no consulta
  });

  // Creación del mapa (una sola vez)

  // El mapa se monta en el contenedor; la escala va en la barra inferior
  useEffect(() => {
    mapa.setTarget(contenedor.current!);
    // Al abrir sin vista en la URL, la provincia entera, a la derecha del panel lateral
    if (!inicial.conVista) {
      const ancho = contenedor.current!.clientWidth;
      const izquierda = ancho >= 640 ? 440 : 24;
      // Lo buscado en la página de inicio, a la derecha del panel; si no, la provincia entera
      if (inicial.encuadre) mapa.getView().fit(transformExtent(inicial.encuadre, "EPSG:4326", "EPSG:3857"), { padding: [80, 80, 80, izquierda], maxZoom: 14 });
      else mapa.getView().fit(EXTENSION_CHUBUT, { padding: [24, 24, 48, izquierda] });
    }
    const escala = new ScaleLine({ target: escalaRef.current!, minWidth: 80 });
    mapa.addControl(escala);

    // Extensión de cada capa del nodo, para "zoom a la capa"
    extensionesDe(WORKSPACE)
      .then((extensiones) =>
        setCapas((actuales) =>
          actuales.map((c) => {
            const e = extensiones[corto(c.id)];
            return c.origen === "nodo" && e ? { ...c, extension: e } : c;
          }),
        ),
      )
      .catch(() => {}); // sin extensión no se muestra el botón de zoom

    // Capas nacionales copiadas al nodo (scripts/importar-capas-nacionales.mjs): se usan en lugar del
    // servicio original, que puede tardar o no responder. Las que no están copiadas siguen igual.
    extensionesDe(WS_NACIONAL)
      .then((copias) =>
        setCapas((actuales) =>
          actuales.map((c) => {
            const tabla = c.id.replaceAll("-", "_");
            if (c.origen !== "catalogo" || !copias[tabla]) return c;
            c.capa.setSource(
              new ImageWMS({
                url: `${PUBLIC_GEOSERVER}/${WS_NACIONAL}/wms`,
                params: { LAYERS: `${WS_NACIONAL}:${tabla}` },
                serverType: "geoserver",
                crossOrigin: "anonymous",
              }),
            );
            return {
              ...c,
              enNodo: true,
              resumen: [c.resumen, "Copia del nodo, recortada al Chubut y actualizada cada semana."].filter(Boolean).join(" "),
              consultable: true,
              exportable: true,
              wfs: true,
              capaWfs: undefined,
              extension: copias[tabla],
              leyenda: `${PUBLIC_GEOSERVER}/${WS_NACIONAL}/wms?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image/png&layer=${WS_NACIONAL}:${tabla}`,
            };
          }),
        ),
      )
      .catch(() => {}); // sin copias, las capas nacionales se piden a su servicio original

    // Lista para el filtro por localidad; si el WFS no responde, el filtro no se muestra
    const fuente = CAPAS_NODO.find((c) => c.filtroLocalidad)?.filtroLocalidad;
    if (fuente) cargarLocalidades(fuente).then(setLocalidades).catch(() => {});
    const fuenteRubros = CAPAS_NODO.find((c) => c.filtroRubro)?.filtroRubro;
    if (fuenteRubros) cargarRubros(fuenteRubros).then(setRubros).catch(() => {});

    return () => {
      mapa.removeControl(escala);
      mapa.setTarget(undefined);
    };
  }, [mapa, inicial.conVista]);


  // Eventos del mapa
  useEffect(() => {
    if (!mapa) return;
    const vista = mapa.getView();

    const alMover = mapa.on("moveend", () => {
      setZoom(vista.getZoom()!);
      escribirUrl();
    });

    const alPasar = mapa.on("pointermove", (e) => {
      if (e.dragging) return;
      setCursor(toLonLat(e.coordinate));
      const elemento = contenedor.current!;
      if (modoRef.current) {
        elemento.style.cursor = "crosshair";
        return;
      }
      const archivos = capasRef.current.filter((c) => c.origen === "archivo" && c.visible).map((c) => c.capa);
      const sobreDato =
        hayDatoEn(capasRef.current.filter((c) => c.origen === "nodo" || (c.origen !== "archivo" && enChubut(e.coordinate))), e.pixel) ||
        mapa.hasFeatureAtPixel(e.pixel, { layerFilter: (l) => archivos.includes(l), hitTolerance: 5 });
      elemento.style.cursor = sobreDato ? "pointer" : "";
    });
    const alSalir = () => setCursor(null);
    mapa.getViewport()!.addEventListener("mouseleave", alSalir);

    const alClic = mapa.on("singleclick", async (e) => {
      if (modoRef.current || Date.now() - finCaptura.current < 600) return; // la herramienta activa usa el clic
      // Las capas están recortadas al Chubut: afuera solo se consultan los proveedores y los archivos del usuario
      const consultables = enChubut(e.coordinate) ? capasRef.current : capasRef.current.filter((c) => c.origen === "archivo" || c.origen === "nodo");
      if (!consultables.some((c) => c.visible)) return;
      const id = ++ultimaConsulta.current;
      popup.setPosition(e.coordinate);
      setConsulta({ estado: "cargando" });
      setGeometrias([]);
      setIndice(0);
      try {
        const hallazgos = await consultar(mapa, consultables, e.coordinate, e.pixel);
        if (id !== ultimaConsulta.current) return; // llegó una consulta más nueva
        setConsulta({ estado: "listo", resultados: hallazgos.map((h) => h.resultado) });
        setGeometrias(hallazgos.map((h) => h.geometria));
      } catch {
        if (id === ultimaConsulta.current) setConsulta({ estado: "error" });
      }
    });

    const alCambiarPantalla = () => setPantallaCompleta(document.fullscreenElement === raiz.current);
    document.addEventListener("fullscreenchange", alCambiarPantalla);

    return () => {
      mapa.un("moveend", alMover.listener);
      mapa.un("pointermove", alPasar.listener);
      mapa.un("singleclick", alClic.listener);
      mapa.getViewport()!.removeEventListener("mouseleave", alSalir);
      document.removeEventListener("fullscreenchange", alCambiarPantalla);
    };
    // escribirUrl solo lee refs y el estado del mapa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapa]);

  // La URL refleja la vista, el mapa base y las capas activas del nodo
  function escribirUrl() {
    if (!mapa) return;
    const vista = mapa.getView();
    const [lon, lat] = toLonLat(vista.getCenter()!);
    const activa = Object.entries(bases).find(([, c]) => c.getVisible())?.[0] ?? SIN_BASE;
    const q = new URLSearchParams({
      zoom: vista.getZoom()!.toFixed(2).replace(/\.?0+$/, ""),
      lat: lat.toFixed(5),
      lng: lon.toFixed(5),
      base: activa,
      capas: capasRef.current
        .filter((c) => (c.origen === "nodo" || c.origen === "catalogo" || c.fija) && c.visible)
        .map((c) => corto(c.id))
        .join(","),
    });
    for (const c of capasRef.current) {
      const f = c.nodo?.filtro;
      if (f && c.filtro && c.filtro.length < f.opciones.length) q.set(f.atributo, c.filtro.join(","));
      if (c.localidades?.length) q.set("localidad", c.localidades.join(","));
      if (c.rubros?.length) q.set("rubro", c.rubros.join("|"));
    }
    history.replaceState(null, "", `${location.pathname}?${q}`);
  }
  useEffect(escribirUrl, [mapa, bases, base, capas]);

  // Resaltado y popup siguen al resultado que se está mirando
  useEffect(() => {
    resaltado.clear();
    const g = geometrias[indice];
    if (!g) return;
    const marca = new Feature(g);
    const grupo = consulta?.estado === "listo" ? consulta.resultados[indice]?.grupo : undefined;
    if (grupo) marca.set("color", colorDelTema(grupo));
    resaltado.addFeature(marca);
    if (g instanceof Point) popup.setPosition(g.getCoordinates());
  }, [geometrias, indice, popup, resaltado, consulta]);

  // Con los datos cargados la ficha crece: se vuelve a encuadrar para que no quede cortada
  useEffect(() => {
    if (consulta?.estado !== "listo") return;
    const cuadro = requestAnimationFrame(() => popup.panIntoView({ animation: { duration: 250 }, margin: MARGEN_FICHA }));
    return () => cancelAnimationFrame(cuadro);
  }, [consulta, indice, popup]);

  const cerrarConsulta = useCallback(() => {
    ultimaConsulta.current++;
    popup.setPosition(undefined);
    setConsulta(null);
    setGeometrias([]);
  }, [popup]);

  useEffect(() => {
    if (!consulta) return;
    const teclado = (e: KeyboardEvent) => e.key === "Escape" && cerrarConsulta();
    window.addEventListener("keydown", teclado);
    return () => window.removeEventListener("keydown", teclado);
  }, [consulta, cerrarConsulta]);

  useEffect(() => {
    editor.setPosition(herramientas.editorTexto?.coordenada);
    // El cuadro recién se puede enfocar cuando el mapa lo muestra (autoFocus llega antes)
    if (herramientas.editorTexto) requestAnimationFrame(() => requestAnimationFrame(() => v.nodoTexto.querySelector("input")?.focus()));
  }, [editor, herramientas.editorTexto, v]);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 4000);
    return () => clearTimeout(t);
  }, [aviso]);

  // Dibujo del área de análisis (un polígono) o de los destinos de las distancias (uno o más puntos)
  const borrarMarca = useCallback(
    (tipo: "Polygon" | "Point", salvo: Feature[] = []) =>
      marcaAnalisis
        .getFeatures()
        .filter((f) => f.getGeometry()?.getType() === tipo && !salvo.includes(f))
        .forEach((f) => marcaAnalisis.removeFeature(f)),
    [marcaAnalisis],
  );

  // listo: con los puntos marcados; cancelado: se descartan y quedan los anteriores
  const terminarCaptura = useCallback(
    (listo: boolean) => {
      const nuevos = capturados.current;
      capturados.current = [];
      setCantidadCapturada(0);
      if (listo && nuevos.length) borrarMarca(nuevos[0].getGeometry()!.getType() as "Polygon" | "Point", nuevos);
      else nuevos.forEach((f) => marcaAnalisis.removeFeature(f));
      alCapturar.current?.(listo && nuevos.length ? nuevos.map((f) => f.getGeometry()!) : null);
      alCapturar.current = null;
      finCaptura.current = Date.now();
      setCaptura(null);
    },
    [borrarMarca, marcaAnalisis],
  );

  function capturar(tipo: "Polygon" | "Point", maximo = MAXIMO_DESTINOS) {
    if (alCapturar.current) terminarCaptura(false);
    herramientas.setModo(null);
    cerrarConsulta();
    setMaximoCaptura(maximo);
    setCaptura(tipo);
    return new Promise<Geometry[] | null>((resolver) => {
      alCapturar.current = resolver;
    });
  }

  useEffect(() => {
    if (!captura) return;
    const draw = new Draw({ type: captura, style: estiloMarcaAnalisis });
    draw.on("drawend", (e) => {
      const marca = new Feature(e.feature.getGeometry()!);
      marcaAnalisis.addFeature(marca);
      capturados.current.push(marca);
      setCantidadCapturada(capturados.current.length);
      // El área es un solo polígono; los destinos se suman hasta tocar "Listo"
      if (captura === "Polygon" || capturados.current.length >= maximoCaptura) terminarCaptura(true);
    });
    mapa.addInteraction(draw);
    const teclado = (e: KeyboardEvent) => {
      if (e.key === "Escape") terminarCaptura(false);
      if (e.key === "Enter" && captura === "Point") terminarCaptura(true);
    };
    window.addEventListener("keydown", teclado);
    return () => {
      mapa.removeInteraction(draw);
      window.removeEventListener("keydown", teclado);
    };
  }, [captura, maximoCaptura, mapa, marcaAnalisis, terminarCaptura]);

  // Las marcas del análisis se ven solo con su panel abierto (el panel conserva lo elegido)
  useEffect(() => {
    capaMarcas.setVisible(panel === "analisis");
    if (panel !== "analisis" && alCapturar.current) terminarCaptura(false);
  }, [panel, capaMarcas, terminarCaptura]);

  // Elemento elegido en el panel de datos: se resalta y se encuadra. En las distancias y tiempos por calles
  // se dibuja además su camino (lo pide al servidor de ruteo; si se elige otra fila antes, se descarta)
  const recorridoPedido = useRef(0);
  async function irAGeometria(g: Geometry, recorrido?: Recorrido) {
    cerrarConsulta();
    resaltado.clear();
    const marca = new Feature(g);
    marca.set("color", "#21708c");
    resaltado.addFeature(marca);
    const pedido = ++recorridoPedido.current;
    if (!recorrido) return encuadrar(g.getExtent(), 16);
    const linea = await trazarRecorrido(recorrido);
    if (pedido !== recorridoPedido.current) return;
    if (!linea) return encuadrar(g.getExtent(), 16); // sin respuesta del ruteo: al menos el elemento
    const camino = new LineString(linea.map((c) => fromLonLat(c)));
    const trazo = new Feature(camino);
    trazo.set("color", "#ff682c");
    resaltado.addFeature(trazo);
    encuadrar(camino.getExtent(), 17);
    recorrer(camino, recorrido.modo);
  }

  // El ícono del modo de viaje va del elemento al lugar por el camino y queda en la llegada. Tarda según el
  // largo en pantalla (entre 1,5 y 4 segundos). Con "Reducir movimiento" del panel de accesibilidad aparece
  // directo en la llegada: es la misma preferencia que el resto del visor (no la del sistema, que en Windows
  // suele estar activa sin que la persona lo sepa). Se va con el resaltado
  const animacionViaje = useRef(0);
  const [modoViaje, setModoViaje] = useState<{ modo: ModoTransporte; haciaIzquierda: boolean } | null>(null);
  function recorrer(camino: LineString, modo: ModoTransporte) {
    cancelAnimationFrame(animacionViaje.current);
    const ubicar = (fraccion: number) => {
      const punto = camino.getCoordinateAt(fraccion);
      const adelante = camino.getCoordinateAt(Math.min(1, fraccion + 0.01));
      const atras = camino.getCoordinateAt(Math.max(0, fraccion - 0.01));
      viaje.setPosition(punto);
      setModoViaje((m) => {
        const haciaIzquierda = adelante[0] === atras[0] ? (m?.haciaIzquierda ?? false) : adelante[0] < atras[0];
        return m?.modo === modo && m.haciaIzquierda === haciaIzquierda ? m : { modo, haciaIzquierda };
      });
    };
    if (duracion() === 0) return ubicar(1);
    ubicar(0);
    const espera = duracion(); // que termine de encuadrar
    const total = Math.min(4000, Math.max(1500, camino.getLength() / (mapa.getView().getResolution() ?? 1) * 6));
    const inicio = performance.now() + espera;
    const paso = (ahora: number) => {
      const t = Math.min(1, Math.max(0, (ahora - inicio) / total));
      ubicar(t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2); // arranca y frena suave
      if (t < 1) animacionViaje.current = requestAnimationFrame(paso);
    };
    animacionViaje.current = requestAnimationFrame(paso);
  }
  useEffect(() => {
    const quitar = () => {
      cancelAnimationFrame(animacionViaje.current);
      viaje.setPosition(undefined);
      setModoViaje(null);
    };
    resaltado.on("clear", quitar);
    return () => {
      resaltado.un("clear", quitar);
      cancelAnimationFrame(animacionViaje.current);
    };
  }, [resaltado, viaje]);

  // Tabla de atributos de una capa: las del catálogo nacional, solo en la extensión del mapa (son de todo el país)
  async function verAtributos(c: CapaVisor) {
    setDatos({ estado: "cargando", titulo: c.titulo });
    try {
      const area = c.origen === "catalogo" ? areaDeExtension(mapa.getView().calculateExtent(mapa.getSize())) : null;
      setDatos({ estado: "listo", tabla: await tablaDeAtributos({ id: c.id, titulo: c.titulo, capa: c }, area) });
    } catch (e) {
      setDatos({ estado: "error", titulo: c.titulo, mensaje: e instanceof Error ? e.message : "No se pudieron leer los datos de la capa." });
    }
  }

  function colorearCapa(id: string, color: string) {
    setCapas((actuales) =>
      actuales.map((c) => {
        if (c.id !== id) return c;
        (c.capa as VectorLayer).setStyle(estiloVector(color));
        return { ...c, color };
      }),
    );
  }

  async function disolver(c: CapaVisor) {
    const fuente = (c.capa as VectorLayer<VectorSource>).getSource()!;
    const unida = await disolverCapa(fuente.getFeatures(), c.titulo);
    if (!unida.length) return;
    fuente.clear();
    fuente.addFeatures(unida);
    setCapas((actuales) => actuales.map((x) => (x.id === c.id ? { ...x, proceso: "influencia-disuelta", titulo: `${x.titulo} (disuelta)` } : x)));
  }

  // --- Acciones ---

  function cambiarCapa(id: string, cambios: Partial<Pick<CapaVisor, "visible" | "opacidad">>) {
    setCapas((actuales) =>
      actuales.map((c) => {
        if (c.id !== id) return c;
        if (cambios.visible !== undefined) c.capa.setVisible(cambios.visible);
        if (cambios.opacidad !== undefined) c.capa.setOpacity(cambios.opacidad);
        return { ...c, ...cambios };
      }),
    );
  }

  // El filtro se aplica en GeoServer: cambia la imagen y también lo que devuelve la consulta por clic
  function filtrarCapa(id: string, cambios: Partial<Pick<CapaVisor, "filtro" | "localidades" | "rubros">>) {
    const c = capas.find((x) => x.id === id);
    if (!c?.nodo) return;
    const nueva = { ...c, ...cambios };
    (c.capa.getSource() as ImageWMS).updateParams({ CQL_FILTER: cqlCapa(c.nodo, nueva.filtro, nueva.localidades, nueva.rubros) });
    setCapas((actuales) => actuales.map((x) => (x.id === id ? nueva : x)));
    // Al sumar localidades, el mapa va hacia ellas (los proveedores se ven al acercar)
    const agregadas = cambios.localidades?.filter((l) => !c.localidades?.includes(l)) ?? [];
    const puntos = localidades.filter((l) => agregadas.includes(claveLocalidad(l))).map((l) => l.coordenada);
    if (puntos.length) encuadrar(boundingExtent(puntos), 13);
  }

  function encuadrar(extension: Extent, maxZoom = 15) {
    const ancho = raiz.current!.clientWidth;
    const alto = raiz.current!.clientHeight;
    const escritorio = ancho >= 640;
    const izquierda = panel && escritorio ? 440 : 24;
    // El panel de datos tapa la derecha (en el celular, la mitad de abajo): lo encuadrado queda fuera de él,
    // dejando siempre al menos 160 px de mapa libre
    const derecha = datos && escritorio ? Math.min((datosAmpliado ? ancho * 0.5 : 336) + 24, Math.max(80, ancho - izquierda - 160)) : 80;
    const abajo = datos && !escritorio ? Math.min(alto * 0.55 + 24, alto - 200) : 80;
    mapa?.getView().fit(extension, { padding: [80, derecha, abajo, izquierda], maxZoom, duration: duracion() });
  }

  function agregarWms(w: CapaWms) {
    if (!mapa) return;
    const capa = recortarAChubut(
      new ImageLayer({
        zIndex: Z.superpuesta,
        // Sin crossOrigin: muchos servidores no envían CORS para las imágenes (la captura puede fallar)
        source: new ImageWMS({ url: w.url, params: { LAYERS: w.nombre } }),
      }),
    );
    mapa.addLayer(capa);
    setCapas((actuales) => [
      ...actuales,
      {
        id: `${w.url}#${w.nombre}`,
        titulo: w.titulo,
        grupo: "Capas agregadas",
        origen: "wms",
        exportable: false, // se pide sin crossOrigin para que cargue aunque el servidor no tenga CORS
        capa,
        visible: true,
        opacidad: 1,
        leyenda: w.leyenda,
        extension: w.extension && transformExtent(w.extension, "EPSG:4326", "EPSG:3857"),
      },
    ]);
  }

  // Archivos del usuario y resultados del análisis. Los resultados no mueven el mapa: la vista es el área de
  // análisis de los procesos siguientes
  function agregarArchivo(titulo: string, features: Feature[], proceso?: Proceso) {
    if (!mapa) return;
    // Por número de capa y no por cuántas hay: un análisis que agrega dos a la vez las sacaba del mismo color
    const color = COLORES_ARCHIVO[idArchivo % COLORES_ARCHIVO.length];
    const fuente = new VectorSource({ features });
    const capa = new VectorLayer({ source: fuente, zIndex: proceso ? Z.resultado : Z.superpuesta, style: estiloVector(color) });
    mapa.addLayer(capa);
    const extension = fuente.getExtent() ?? undefined;
    setCapas((actuales) => [
      ...actuales,
      {
        id: `archivo-${++idArchivo}`,
        titulo: proceso ? `Resultado: ${titulo}` : titulo,
        grupo: proceso ? GRUPO_RESULTADOS : "Capas agregadas",
        origen: "archivo",
        capa,
        visible: true,
        opacidad: 1,
        color,
        extension,
        proceso,
      },
    ]);
    if (extension && !proceso) encuadrar(extension);
  }

  function quitarCapa(id: string) {
    const c = capas.find((x) => x.id === id);
    if (c) mapa?.removeLayer(c.capa);
    setCapas((actuales) => actuales.filter((x) => x.id !== id));
  }

  // Vuelve el visor a como estaba antes de usar herramientas: quita mediciones, dibujos, la ficha, la
  // ubicación, las marcas y capas de resultado del análisis y el panel de datos. Las capas encendidas,
  // sus filtros y las capas agregadas por el usuario (archivos y WMS) quedan como están.
  function limpiarVisor() {
    if (!mapa) return;
    if (alCapturar.current) terminarCaptura(false);
    herramientas.setModo(null);
    herramientas.borrarTodo();
    cerrarConsulta();
    resaltado.clear();
    ubicacion.clear();
    marcaAnalisis.clear();
    capas.filter((c) => c.proceso).forEach((c) => mapa.removeLayer(c.capa));
    setCapas((actuales) => actuales.filter((c) => !c.proceso));
    setDatos(null);
    setReinicioAnalisis((n) => n + 1);
    setAviso("Se limpió el visor.");
  }

  function elegirBase(id: string) {
    for (const [clave, capa] of Object.entries(bases)) capa.setVisible(clave === id);
    setBase(id);
  }

  function irA(l: Lugar) {
    const centro = fromLonLat([l.lon, l.lat]);
    if (!l.proveedor) {
      mapa?.getView().animate({ center: centro, zoom: 13, duration: duracion() * 2 });
      return;
    }
    // Proveedor buscado por CUIT: se acerca con el punto en la parte baja del mapa, para que la ficha entre
    // arriba, y al terminar se abre su ficha como al consultarlo con un clic
    if (!mapa) return;
    const nodo = CAPAS_NODO.find((c) => c.nombre === `${WORKSPACE}:proveedores_radicacion`)!;
    const vista = mapa.getView();
    const zoom = 17;
    const alto = mapa.getSize()?.[1] ?? 0;
    herramientas.setModo(null);
    cerrarConsulta();
    const id = ultimaConsulta.current;
    vista.animate({ center: [centro[0], centro[1] + alto * 0.25 * vista.getResolutionForZoom(zoom)], zoom, duration: duracion() * 2 }, () => {
      if (id !== ultimaConsulta.current) return; // hubo otra consulta mientras se movía el mapa
      setIndice(0);
      setConsulta({ estado: "listo", resultados: [fichaNodo(nodo, l.proveedor!)] });
      setGeometrias([new Point(centro)]);
    });
  }

  // ?cuit=: proveedor elegido en la página de inicio; se va a él y se abre su ficha, como al buscar su CUIT
  useEffect(() => {
    if (!mapa || !inicial.cuit) return;
    const q = new URLSearchParams({
      service: "WFS", version: "2.0.0", request: "GetFeature", typeNames: `${WORKSPACE}:proveedores_radicacion`,
      srsName: "EPSG:3857", outputFormat: "application/json", CQL_FILTER: `cuit = '${inicial.cuit}'`,
    });
    fetch(`${PUBLIC_GEOSERVER}/${WORKSPACE}/wfs?${q}`)
      .then((r) => r.json())
      .then((d: { features: { properties: Record<string, unknown>; geometry: { coordinates: number[] } | null }[] }) => {
        const f = d.features.find((x) => x.geometry);
        if (!f) return;
        const [lon, lat] = toLonLat(f.geometry!.coordinates);
        irA({ nombre: String(f.properties.entidad ?? ""), detalle: "", lon, lat, proveedor: f.properties });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez, con el mapa listo
  }, [mapa]);

  function miUbicacion() {
    if (!navigator.geolocation) return setAviso("El navegador no permite obtener la ubicación.");
    setUbicando(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUbicando(false);
        const { longitude, latitude, accuracy } = pos.coords;
        const centro = fromLonLat([longitude, latitude]);
        ubicacion.clear();
        ubicacion.addFeatures([
          new Feature(circular([longitude, latitude], accuracy, 64).transform("EPSG:4326", "EPSG:3857")),
          new Feature(new Point(centro)),
        ]);
        mapa?.getView().animate({ center: centro, zoom: 15, duration: duracion() * 2 });
      },
      () => {
        setUbicando(false);
        setAviso("No se pudo obtener tu ubicación. Revisá los permisos del navegador.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function alternarGrilla() {
    if (!mapa) return;
    if (grilla) {
      mapa.removeLayer(grilla);
      setGrilla(null);
      return;
    }
    const nueva = new Graticule({
      showLabels: true,
      wrapX: false,
      zIndex: Z.grilla,
      strokeStyle: new Stroke({ color: "rgba(31, 41, 51, 0.5)", width: 1, lineDash: [3, 4] }),
    });
    mapa.addLayer(nueva);
    setGrilla(nueva);
  }

  function alternarPantallaCompleta() {
    if (document.fullscreenElement) return void document.exitFullscreen();
    // En iPhone no existe para páginas web y otros navegadores la pueden tener bloqueada
    const noSePudo = () => setAviso("Este navegador no permite la pantalla completa.");
    if (!raiz.current?.requestFullscreen) return noSePudo();
    raiz.current.requestFullscreen().catch(noSePudo);
  }

  async function exportar(accion: () => Promise<void>) {
    // Servicios sin CORS: el navegador no deja copiar sus imágenes a la captura
    const bloquean = capas.filter((c) => c.visible && c.exportable === false).map((c) => c.titulo);
    if (bloquean.length) {
      setAviso(`Para exportar, apagá ${bloquean.join(", ")}: el servicio no permite copiar sus imágenes.`);
      return;
    }
    try {
      await accion();
    } catch {
      setAviso("No se pudo exportar: alguna capa externa no permite usar sus imágenes. Quitala e intentá de nuevo.");
    }
  }

  const atribuciones = () =>
    (MAPAS_BASE.find((b) => b.id === base)?.atribucion ?? "").replace(/<[^>]+>/g, "");

  const contenidoPanel = {
    capas: (
      <PanelCapas
        capas={capas}
        localidades={localidades}
        rubros={rubros}
        onAtributos={verAtributos}
        onColor={colorearCapa}
        onDisolver={disolver}
        onCambiar={cambiarCapa}
        onFiltrar={filtrarCapa}
        onZoom={(c) => c.extension && encuadrar(c.extension)}
        onQuitar={quitarCapa}
      />
    ),
    base: <PanelMapasBase base={base} onElegir={elegirBase} />,
    agregar: <PanelAgregar onAgregarWms={agregarWms} onAgregarArchivo={(titulo, features) => agregarArchivo(titulo, features)} />,
    analisis: (
      <PanelAnalisis
        key={reinicioAnalisis}
        capas={capas}
        dibujos={herramientas.dibujados}
        extensionMapa={() => mapa.getView().calculateExtent(mapa.getSize())}
        capturar={capturar}
        onBorrarMarca={(tipo) => borrarMarca(tipo)}
        onResultado={agregarArchivo}
        onDatos={setDatos}
      />
    ),
    ayuda: <PanelAyuda />,
    accesibilidad: <PanelAccesibilidad />,
  };

  const baseActual = MAPAS_BASE.find((b) => b.id === base);

  return (
    <div
      ref={raiz}
      className="relative h-dvh w-full overflow-hidden bg-fondo text-texto"
      // Con el panel de datos abierto, la barra de herramientas y el zoom se corren a su izquierda
      style={{ "--panel-datos": datos ? (datosAmpliado ? "calc(50vw + 0.75rem)" : "calc(21rem + 0.75rem)") : "0px" } as React.CSSProperties}
    >
      <div ref={contenedor} className="absolute inset-0" />

      <PanelLateral panel={panel} onPanel={setPanel} onLugar={irA} reinicio={reinicioAnalisis} minimizado={captura != null}>
        {panel && panel !== "analisis" && contenidoPanel[panel]}
        {/* El análisis queda montado: conserva lo elegido y el resultado al pasar a otro panel */}
        <div hidden={panel !== "analisis"}>{contenidoPanel.analisis}</div>
      </PanelLateral>

      <BarraHerramientas
        modo={herramientas.modo}
        onModo={(m) => {
          if (m) cerrarConsulta(); // una herramienta activa cierra la ficha de consulta
          if (m && captura) terminarCaptura(false);
          herramientas.setModo(m);
        }}
        cantidad={herramientas.cantidad}
        grilla={grilla != null}
        onGrilla={alternarGrilla}
        pantallaCompleta={pantallaCompleta}
        onPantallaCompleta={alternarPantallaCompleta}
        onUbicacion={miUbicacion}
        ubicando={ubicando}
        onCaptura={() => mapa && exportar(() => capturaPng(mapa))}
        onImprimir={(titulo, orientacion) =>
          mapa
            ? exportar(() =>
                imprimirPdf(mapa, {
                  titulo,
                  orientacion,
                  atribuciones: atribuciones(),
                  leyenda: capas.filter((c) => c.visible).map((c) => c.titulo + detalleFiltro(c)),
                  nota: capas.find((c) => c.visible && c.nodo?.aproximadas)?.nodo?.aproximadas,
                  consultado: consulta?.estado === "listo" ? consulta.resultados[indice] : undefined,
                  marca: (() => {
                    const g = geometrias[indice];
                    const grupo = consulta?.estado === "listo" ? consulta.resultados[indice]?.grupo : undefined;
                    return g instanceof Point ? { coordenada: g.getCoordinates(), color: grupo ? colorDelTema(grupo) : "#21708c" } : undefined;
                  })(),
                }),
              )
            : Promise.resolve()
        }
        onBorrarTodo={herramientas.borrarTodo}
        onLimpiar={limpiarVisor}
        onExportar={herramientas.exportarDibujos}
        ocultaEnMovil={panel !== null}
      />

      {/* Abajo a la derecha: zoom con nivel, como en el visor de IDERA */}
      <div className={`${tarjeta} absolute right-3 bottom-10 z-10 flex flex-col items-center p-1 sm:right-[calc(var(--panel-datos)+0.75rem)]`}>
        <BotonIcono icono={Plus} etiqueta="Acercar" onClick={() => mapa?.getView().animate({ zoom: zoom + 1, duration: duracion() / 2 })} />
        <span className="py-0.5 text-sm font-semibold tabular-nums" aria-label={`Nivel de zoom ${Math.round(zoom)}`}>
          {Math.round(zoom)}
        </span>
        <BotonIcono icono={Minus} etiqueta="Alejar" onClick={() => mapa?.getView().animate({ zoom: zoom - 1, duration: duracion() / 2 })} />
      </div>

      {/* Abajo: escala, coordenadas del cursor y fuentes */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex items-end justify-between gap-3 text-xs">
        <div className={`${tarjeta} pointer-events-auto flex items-center gap-3 px-2.5 py-1.5 shadow-sm`}>
          <div ref={escalaRef} className="escala" />
          <span className="min-w-[13rem] text-tenue tabular-nums max-sm:hidden">
            {cursor ? `Lat ${cursor[1].toFixed(5)}°  Lon ${cursor[0].toFixed(5)}°` : "Mové el cursor sobre el mapa"}
          </span>
        </div>
        {baseActual && (
          <div
            className="pointer-events-auto ml-auto rounded-md bg-fondo/85 px-2 py-0.5 text-xs text-tenue [&_a]:text-tenue"
            dangerouslySetInnerHTML={{ __html: baseActual.atribucion }}
          />
        )}
      </div>

      {datos && (
        <PanelDatos
          datos={datos}
          ampliado={datosAmpliado}
          onAmpliar={() => setDatosAmpliado(!datosAmpliado)}
          onCerrar={() => setDatos(null)}
          onIr={irAGeometria}
        />
      )}

      {captura && (
        <div
          role="status"
          className={`${tarjeta} absolute top-3 left-1/2 z-30 flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-3 py-2 pr-2 pl-3.5 text-sm max-sm:top-auto max-sm:bottom-16`}
        >
          <span>
            {captura === "Polygon"
              ? "Dibujá la zona: un clic en cada esquina y doble clic para terminar."
              : cantidadCapturada === 0
                ? maximoCaptura === 1
                  ? "Hacé clic en el mapa para marcar el lugar."
                  : "Hacé clic en el mapa para marcar el lugar. Podés marcar varios."
                : `${cantidadCapturada} ${cantidadCapturada === 1 ? "lugar marcado" : "lugares marcados"}. Marcá otro o tocá Listo.`}
          </span>
          {captura === "Point" && maximoCaptura > 1 && (
            <button type="button" className={botonPrimario} disabled={cantidadCapturada === 0} onClick={() => terminarCaptura(true)}>
              <Check className="size-4" aria-hidden /> Listo
            </button>
          )}
          <button type="button" className={botonSecundario} onClick={() => terminarCaptura(false)}>
            <X className="size-4" aria-hidden /> Cancelar
          </button>
        </div>
      )}

      {aviso && (
        <div role="alert" className="absolute bottom-16 left-1/2 z-30 max-w-sm -translate-x-1/2 rounded-lg bg-tinta px-4 py-2.5 text-sm text-white shadow-lg">
          {aviso}
        </div>
      )}

      {modoViaje &&
        createPortal(
          <span
            aria-hidden
            className="grid size-8 place-items-center rounded-full border-2 border-white bg-[#ff682c] text-white shadow-md"
            style={{ transform: modoViaje.haciaIzquierda ? "scaleX(-1)" : undefined }}
          >
            {modoViaje.modo === "auto" ? <Car className="size-4.5" /> : modoViaje.modo === "bici" ? <Bike className="size-4.5" /> : <PersonStanding className="size-4.5" />}
          </span>,
          v.nodoViaje,
        )}

      {consulta &&
        createPortal(
          <FichaConsulta consulta={consulta} indice={indice} onIndice={setIndice} onCerrar={cerrarConsulta} />,
          v.nodoPopup,
        )}

      {herramientas.editorTexto &&
        createPortal(
          <form
            className={`${tarjeta} flex gap-1.5 p-1.5`}
            onSubmit={(e) => {
              e.preventDefault();
              herramientas.confirmarTexto(new FormData(e.currentTarget).get("texto") as string);
            }}
          >
            <input
              name="texto"
              placeholder="Escribí el texto"
              aria-label="Texto a ubicar en el mapa"
              className={`${campo} w-48`}
              onChange={(e) => herramientas.editorTexto?.feature.set("texto", e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && herramientas.confirmarTexto("")}
            />
            <button type="submit" className={botonPrimario}>
              Listo
            </button>
          </form>,
          v.nodoTexto,
        )}
    </div>
  );

}
