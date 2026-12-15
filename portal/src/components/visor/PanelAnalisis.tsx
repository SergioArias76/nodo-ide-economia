"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type Feature from "ol/Feature";
import type { Extent } from "ol/extent";
import { Point, Polygon, type Geometry } from "ol/geom";
import { extend } from "ol/extent";
import { getArea } from "ol/sphere";
import { toLonLat } from "ol/proj";
import {
  ArrowLeft, CircleDashed, Hash, LoaderCircle, MapPinned, PencilLine, Route, Shapes, Sigma, SquaresIntersect, Table, Timer, Trash2,
  TriangleAlert, type LucideIcon,
} from "lucide-react";
import {
  AREAS, DERIVADAS, MAXIMO, MAXIMO_DESTINOS, MAXIMO_TRAZADOS, MODOS, OPERACIONES, PROCESOS, RELACIONES, RELACIONES_TEXTO, TIEMPOS, aMapa, alcanceLlegada, aproximados, areaDeExtension,
  camposDe, columnasDe, compararInfluencia, contar, derivadas, distancias, esAnalizable, estadisticas, formatoDistancia, formatoDuracion,
  formatoNumero, influencia, llegada, nombreDe, obtener, superposicion, trazarRecorridos,
  type AreaAnalisis, type CampoEntrada, type Derivada, type Entrada, type GFeatures, type ModoTransporte, type Operacion, type Recorrido,
  type Proceso, type Relacion,
} from "./analisis";
import type { EstadoDatos } from "./PanelDatos";
import { Titulo, botonPrimario, botonSecundario, campo, reset } from "./ui";
import { detalleFiltro, type CapaVisor } from "./tipos";

const ICONOS: Record<Proceso, LucideIcon> = {
  conteo: Hash,
  estadisticas: Sigma,
  influencia: CircleDashed,
  superposicion: SquaresIntersect,
  distancias: Route,
  llegada: Timer,
  geometrias: Shapes,
};

const DIBUJOS = "dibujos";

type Props = {
  capas: CapaVisor[];
  dibujos: () => Feature[]; // puntos, líneas y polígonos dibujados con la barra de herramientas
  extensionMapa: () => Extent;
  // Pide al usuario un área (un polígono) o destinos (uno o más puntos) sobre el mapa; null si cancela
  capturar: (tipo: "Polygon" | "Point", maximo?: number) => Promise<Geometry[] | null>;
  onBorrarMarca: (tipo: "Polygon" | "Point") => void;
  onResultado: (titulo: string, features: Feature[], proceso: Proceso) => void;
  onDatos: (d: EstadoDatos) => void;
};

type Estado =
  | { tipo: "inicial" }
  | { tipo: "corriendo"; mensaje: string }
  | { tipo: "error"; mensaje: string }
  // aviso: lo que hay que saber para no leer mal el resultado; detalle: lo demás, plegado
  | { tipo: "listo"; mensaje: ReactNode; numero?: number; total?: number; aviso?: string; detalle?: ReactNode };

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-tenue">
      {etiqueta}
      {children}
    </label>
  );
}

const esperar = () => new Promise((r) => setTimeout(r, 30)); // deja pintar el mensaje antes de un cálculo largo
const num = (s: string) => Number(s.trim().replace(",", "."));
// En los nombres de los resultados encadenados no se repite "Resultado:"
const sinPrefijo = (t: string) => t.replace(/^Resultado: /, "");

const VIAJE: Record<ModoTransporte, string> = { auto: "en vehículo", bici: "en bicicleta", pie: "a pie" };
const textoTiempo = (minutos: number) => (minutos < 60 ? `${minutos} minutos` : minutos === 60 ? "1 hora" : `${formatoNumero(minutos / 60, 1)} horas`);

export default function PanelAnalisis({ capas, dibujos, extensionMapa, capturar, onBorrarMarca, onResultado, onDatos: abrirDatos }: Props) {
  const [proceso, setProceso] = useState<Proceso | null>(null);
  const [estado, setEstado] = useState<Estado>({ tipo: "inicial" });

  // La lista del último resultado. En el celular el panel de datos taparía la respuesta: se abre con el botón
  const [lista, setLista] = useState<EstadoDatos | null>(null);
  const onDatos = (d: EstadoDatos) => {
    setLista(d);
    if (window.innerWidth >= 640) abrirDatos(d);
  };

  // Parámetros (se conservan al cambiar de proceso y de panel)
  const [entradaId, setEntradaId] = useState("");
  const [area, setArea] = useState<AreaAnalisis>("mapa");
  const [areaDibujada, setAreaDibujada] = useState<Polygon | null>(null);
  const [nuevaCapa, setNuevaCapa] = useState(false);
  const [leidos, setLeidos] = useState<{ capa: string; campos: CampoEntrada[] } | null>(null);
  const [campoSel, setCampoSel] = useState("");
  const [operacion, setOperacion] = useState<Operacion>("suma");
  const [sumarizarSel, setSumarizar] = useState<string | null>(null); // null: sin elegir, se propone uno
  const [distancia, setDistancia] = useState("500");
  const [unidad, setUnidad] = useState<"meters" | "kilometers">("meters");
  // Área de influencia: los lugares de referencia y lo que se cuenta cerca ("" = nada; null = sin elegir)
  const [referenciaId, setReferenciaId] = useState("");
  const [comparaId, setComparaId] = useState<string | null>(null);
  const [otraId, setOtraId] = useState("");
  const [relacion, setRelacion] = useState<Relacion>("interseccion");
  const [destinoTipo, setDestinoTipo] = useState<"puntos" | "coordenada">("puntos");
  const [destinos, setDestinos] = useState<number[][]>([]);
  const [lon, setLon] = useState("");
  const [lat, setLat] = useState("");
  const [tipoDistancia, setTipoDistancia] = useState<"recta" | "red">("recta");
  const [modo, setModo] = useState<ModoTransporte>("auto");
  const [derivada, setDerivada] = useState<Derivada>("centroide");
  const [minutos, setMinutos] = useState(60);

  const hayDibujos = dibujos().length > 0;
  const entradas: Entrada[] = [
    ...capas.filter((c) => c.visible && esAnalizable(c)).map((c) => ({ id: c.id, titulo: c.titulo, capa: c })),
    ...(hayDibujos ? [{ id: DIBUJOS, titulo: "Dibujos del mapa", features: dibujos }] : []),
  ];
  // Sin elegir, lo más probable: se analizan los proveedores; en "¿Qué hay cerca?" los lugares de referencia son la
  // otra capa (centros de salud, escuelas) y los proveedores, lo que se cuenta
  const esProveedores = (e: Entrada) => e.capa?.nodo?.filtroRubro != null;
  const original = (e: Entrada) => !e.capa?.proceso;
  const entrada =
    proceso === "influencia"
      ? (entradas.find((e) => e.id === referenciaId) ?? entradas.find((e) => original(e) && !e.capa?.nodo) ?? entradas.find(original) ?? entradas[0])
      : (entradas.find((e) => e.id === entradaId) ?? entradas.find(esProveedores) ?? entradas[0]);
  const otras = entradas.filter((e) => e.id !== entrada?.id);
  // Para ver qué queda adentro hacen falta zonas: si hay un área de influencia calculada, es la que se propone
  const otra = otras.find((e) => e.id === otraId) ?? otras.find((e) => e.capa?.proceso?.startsWith("influencia")) ?? otras[0];
  const compara = comparaId === null ? otras.find((e) => original(e) && esProveedores(e)) : otras.find((e) => e.id === comparaId);
  const apagadas = capas.filter((c) => !c.visible && esAnalizable(c)).length;

  // Campos de la capa de entrada (tipos reales del servicio), para las estadísticas
  const claveEntrada = entrada?.id;
  useEffect(() => {
    if (proceso !== "estadisticas" || !entrada) return;
    let vigente = true;
    camposDe(entrada)
      .then((cs) => vigente && setLeidos({ capa: entrada.id, campos: cs }))
      .catch(() => vigente && setLeidos({ capa: entrada.id, campos: [] }));
    return () => {
      vigente = false;
    };
    // entrada cambia de identidad en cada render; alcanza con su id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proceso, claveEntrada]);

  // null: todavía se están leyendo, o no hay capa de entrada (por ejemplo, con todas las capas apagadas)
  const campos = leidos && claveEntrada && leidos.capa === claveEntrada ? leidos.campos : null;
  const numericos = campos?.filter((c) => c.numerico) ?? [];
  const sumarizar = sumarizarSel ?? campos?.find((c) => c.atributo === "localidad")?.atributo ?? "";
  // "Cantidad de elementos" (sin campo) sirve para contar; las demás operaciones necesitan un campo numérico
  const CANTIDAD = "__cantidad";
  const operacionReal: Operacion = numericos.length ? operacion : "cuenta";
  const campoElegido =
    campoSel === CANTIDAD && operacionReal === "cuenta" ? null : (numericos.find((c) => c.atributo === campoSel) ?? (operacionReal === "cuenta" && !numericos.length ? null : numericos[0]));

  const destinoCoordenada = [num(lon), num(lat)];
  const coordenadaValida =
    lon.trim() !== "" && lat.trim() !== "" && !destinoCoordenada.some(isNaN) && Math.abs(destinoCoordenada[0]) <= 180 && Math.abs(destinoCoordenada[1]) <= 90;

  // Como en el INDEC, "Ejecutar" se habilita cuando están todos los parámetros obligatorios
  const faltante = (() => {
    if (!entrada) return "Falta elegir qué analizar.";
    if (proceso !== "llegada" && area === "dibujo" && !areaDibujada) return "Falta dibujar la zona.";
    if (proceso === "estadisticas" && !campos) return "Leyendo los datos de la capa…";
    if (proceso === "influencia" && distancia.trim() === "") return "Falta escribir la distancia.";
    if (proceso === "influencia" && !(num(distancia) > 0)) return "La distancia tiene que ser un número mayor que cero.";
    if (proceso === "superposicion" && !otra) return "Falta una segunda capa: encendela en el panel Capas.";
    const conLugar = proceso === "distancias" || proceso === "llegada";
    if (conLugar && destinoTipo === "puntos" && !destinos.length) return "Falta marcar el lugar en el mapa.";
    if (conLugar && destinoTipo === "coordenada" && (lon.trim() === "" || lat.trim() === "")) return "Falta escribir la longitud y la latitud del lugar.";
    if (conLugar && destinoTipo === "coordenada" && !coordenadaValida) return "La longitud va de -180 a 180 y la latitud de -90 a 90 (en el Chubut, cerca de -68 y -44).";
    return null;
  })();

  // Lo que se va a calcular, en una frase, antes de hacerlo
  const nombreCapa = (e?: Entrada) => (e ? sinPrefijo(e.titulo) + detalleFiltro(e.capa) : "");
  const zona = area === "mapa" ? " en lo que se ve en el mapa" : area === "dibujo" ? " en la zona dibujada" : "";
  const frase = (() => {
    const quien = <b>{nombreCapa(entrada)}</b>;
    const radio = `${distancia} ${unidad === "meters" ? "m" : "km"}`;
    const tiempo = textoTiempo(minutos);
    const viaje = VIAJE[modo];
    switch (proceso) {
      case "influencia":
        return compara ? <>Cuántos de <b>{nombreCapa(compara)}</b> están a menos de {radio} de cada {quien}{zona}.</> : <>Dibuja un área de {radio} alrededor de cada {quien}{zona}.</>;
      case "llegada":
        return <>Cuáles de {quien} llegan al lugar marcado en menos de {tiempo}, {viaje}.</>;
      case "distancias":
        return <>A qué distancia está cada uno de {quien}{zona} desde el lugar marcado, {tipoDistancia === "recta" ? "en línea recta" : `por calles, ${viaje}`}.</>;
      case "conteo":
        return <>Cuántos {quien} hay{zona || " en total"}.</>;
      case "superposicion":
        return otra ? <>{relacion === "interseccion" ? "La parte de" : relacion === "diferencia" ? "La parte de" : "La unión de"} {quien}{zona} {relacion === "interseccion" ? "que queda dentro de" : relacion === "diferencia" ? "que queda fuera de" : "con"} <b>{nombreCapa(otra)}</b>.</> : null;
      default:
        return null;
    }
  })();

  // Al entrar a una herramienta o volver al menú, desde arriba: el panel conservaba el desplazamiento anterior
  const inicio = useRef<HTMLDivElement>(null);
  useEffect(() => {
    inicio.current?.parentElement?.scrollTo({ top: 0 });
  }, [proceso]);

  // El avance y el resultado aparecen debajo del formulario: se los trae a la vista
  const salida = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (estado.tipo !== "inicial")
      salida.current?.scrollIntoView({ block: "nearest", behavior: document.documentElement.hasAttribute("data-sin-animaciones") ? "auto" : "smooth" });
  }, [estado]);

  async function dibujarArea() {
    const g = await capturar("Polygon");
    if (g?.[0] instanceof Polygon) setAreaDibujada(g[0]);
  }

  async function marcarDestinos() {
    const g = await capturar("Point", proceso === "llegada" ? 1 : undefined);
    if (g) setDestinos(g.filter((p): p is Point => p instanceof Point).map((p) => toLonLat(p.getCoordinates())));
  }

  // Tiempo de llegada: un solo lugar (el primero marcado), y el área sale del tiempo y del modo
  const lugar = destinoTipo === "puntos" ? destinos[0] : destinoCoordenada;
  const areaDeAnalisis = (): Polygon | null =>
    proceso === "llegada"
      ? alcanceLlegada(lugar, minutos, modo)
      : area === "mapa" ? areaDeExtension(extensionMapa()) : area === "dibujo" ? areaDibujada : null;

  async function ejecutar() {
    if (!proceso || !entrada || faltante) return;
    const tituloEntrada = sinPrefijo(entrada.titulo) + detalleFiltro(entrada.capa);
    const nombre = (detalle = "") => `${PROCESOS[proceso].nombre}${detalle} - ${tituloEntrada}`;
    const recorte = areaDeAnalisis();
    setLista(null);
    const pedir = async (e: Entrada) => {
      setEstado({ tipo: "corriendo", mensaje: `Obteniendo los datos de ${e.titulo}…` });
      return obtener(e, recorte);
    };
    const avisoTope = (truncado: boolean, titulo: string) =>
      truncado ? `${titulo} tiene más de ${MAXIMO.toLocaleString("es-AR")} en la zona: se usaron los primeros. Elegí una zona más chica para un resultado completo.` : undefined;
    const avisoPrecision = (f: GFeatures) => {
      const n = aproximados(f);
      return n ? `${n.toLocaleString("es-AR")} de ${f.length.toLocaleString("es-AR")} tienen ubicación aproximada, sin la altura exacta del domicilio: su distancia también lo es.` : undefined;
    };
    const capa = (titulo: string, gf: GFeatures, aviso?: string) => {
      if (!gf.length) return setEstado({ tipo: "error", mensaje: "No hay ninguno que cumpla con lo pedido. Probá con otra zona u otra capa." });
      onResultado(titulo, aMapa(gf), proceso);
      setEstado({
        tipo: "listo",
        numero: gf.length,
        aviso,
        mensaje: proceso === "superposicion" && relacion !== "union" ? `${gf.length === 1 ? "queda" : "quedan"} ${relacion === "interseccion" ? "adentro" : "afuera"}. Ya se ven en el mapa.` : "en el resultado. Ya se ven en el mapa.",
        detalle: (
          <>
            Se agregó al panel Capas como <b>Resultado: {titulo}</b>. Desde ahí se puede ver la tabla, cambiar el color, descargar o quitar.
          </>
        ),
      });
    };

    try {
      if (proceso === "conteo") {
        setEstado({ tipo: "corriendo", mensaje: "Contando…" });
        const n = await contar(entrada, recorte);
        let aviso: string | undefined;
        if (nuevaCapa && n > 0) {
          const { features, truncado } = await pedir(entrada);
          onResultado(nombre(), aMapa(features), proceso);
          aviso = avisoTope(truncado, entrada.titulo);
        }
        return setEstado({
          tipo: "listo",
          numero: n,
          aviso,
          mensaje: (
            <>
              {tituloEntrada} {area === "capa" ? "en total" : area === "mapa" ? "en lo que se ve en el mapa" : "en la zona dibujada"}
              {nuevaCapa && n > 0 && <>. Se agregó la capa con el resultado.</>}
            </>
          ),
        });
      }

      const { features, truncado } = await pedir(entrada);
      const aviso = avisoTope(truncado, entrada.titulo);
      if (!features.length)
        return setEstado({
          tipo: "error",
          mensaje:
            proceso === "llegada"
              ? `Ningún elemento de ${tituloEntrada} está lo bastante cerca para llegar en ${minutos} minutos.`
              : `No hay ${tituloEntrada}${zona}. Alejá el mapa o elegí otra zona.`,
        });
      setEstado({ tipo: "corriendo", mensaje: `Procesando ${features.length.toLocaleString("es-AR")}…` });
      await esperar();

      switch (proceso) {
        case "estadisticas": {
          const c = campoElegido;
          const sum = sumarizar ? campos?.find((x) => x.atributo === sumarizar) : undefined;
          const filas = estadisticas(features, c?.atributo ?? null, operacionReal, sum ?? null);
          const valor = c ? `${{ cuenta: "Cantidad", suma: "Suma", promedio: "Promedio", maximo: "Máximo", minimo: "Mínimo" }[operacionReal]} de ${c.etiqueta}` : "Cantidad";
          onDatos({
            estado: "listo",
            tabla: {
              titulo: `Resultado: ${nombre()}`,
              subtitulo: `${valor}${sum ? ` por ${sum.etiqueta.toLowerCase()}` : ""} · ${AREAS.find((a) => a.valor === area)!.etiqueta}`,
              columnas: [
                { clave: "grupo", etiqueta: sum?.etiqueta ?? "" },
                { clave: "valor", etiqueta: valor, numerico: true },
                ...(c ? [{ clave: "elementos", etiqueta: "Elementos con dato", numerico: true }] : []),
              ],
              // de mayor a menor (en el panel se puede ordenar por cualquier columna)
              filas: filas
                .sort((a, b) => (isNaN(b.valor) ? -1 : isNaN(a.valor) ? 1 : b.valor - a.valor))
                .map((f) => ({ ...f, valor: isNaN(f.valor) ? null : Number(f.valor.toFixed(4)) })),
              archivo: `estadisticas ${entrada.titulo}`,
              aviso,
            },
          });
          const total = filas.length === 1 && !sum ? filas[0] : null;
          return setEstado({
            tipo: "listo",
            numero: total ? total.valor : undefined,
            aviso,
            mensaje: total ? (
              <>
                es {c ? `${operacionReal === "promedio" || operacionReal === "maximo" || operacionReal === "minimo" ? "el" : "la"} ${valor.toLowerCase()}` : "el total"} de {tituloEntrada}.
              </>
            ) : (
              <>
                {filas.length.toLocaleString("es-AR")} {filas.length === 1 ? "grupo" : "grupos"} por {sum!.etiqueta.toLowerCase()}. El primero es <b>{filas[0].grupo}</b>, con{" "}
                {formatoNumero(filas[0].valor)}. La lista completa se puede descargar.
              </>
            ),
          });
        }

        case "influencia": {
          const d = num(distancia);
          const radio = `${d.toLocaleString("es-AR")} ${unidad === "meters" ? "m" : "km"}`;
          const { entrada: conArea, areas } = await influencia(features, d, unidad);
          if (!compara) return capa(nombre(` de ${radio}`), areas, aviso);

          // Comparación con otra capa: se pide en el área de análisis ampliada hasta cubrir las áreas de influencia
          const capaAreas = aMapa(areas);
          let zona: Polygon | null = null;
          if (recorte) {
            const e = recorte.getExtent().slice();
            capaAreas.forEach((f) => extend(e, f.getGeometry()!.getExtent()));
            zona = areaDeExtension(e);
          }
          setEstado({ tipo: "corriendo", mensaje: `Obteniendo los datos de ${compara.titulo}…` });
          const segunda = await obtener(compara, zona);
          const tituloCompara = sinPrefijo(compara.titulo) + detalleFiltro(compara.capa);
          setEstado({ tipo: "corriendo", mensaje: `Comparando ${segunda.features.length.toLocaleString("es-AR")} con las áreas…` });
          await esperar();
          const { porArea, cercanos } = await compararInfluencia(conArea, areas, segunda.features, (n) =>
            setEstado({ tipo: "corriendo", mensaje: `Comparando: ${n.toLocaleString("es-AR")} de ${segunda.features.length.toLocaleString("es-AR")}…` }),
          );
          const nombres = conArea.map((f) => nombreDe(f.properties, entrada.capa));

          // Capas de resultado: las áreas con la cantidad de elementos dentro, y los elementos que quedan dentro
          onResultado(
            nombre(` de ${radio}`),
            aMapa(areas.map((a, j) => ({ ...a, properties: { ...a.properties, capa_comparada: tituloCompara, cantidad_dentro: porArea[j] } }))),
            proceso,
          );
          const dentro = segunda.features.flatMap((f, i) =>
            cercanos[i].dentro
              ? [{ ...f, properties: { ...f.properties, mas_cercano: nombres[cercanos[i].indice], distancia: formatoDistancia(cercanos[i].metros) } }]
              : [],
          );
          if (dentro.length) onResultado(`${tituloCompara} a menos de ${radio} de ${tituloEntrada}`, aMapa(dentro), "superposicion");

          // Tablas: por elemento de entrada y por elemento comparado
          const [columnasEntrada, columnasCompara] = await Promise.all([columnasDe(entrada), columnasDe(compara)]);
          const etiquetaDentro = `${sinPrefijo(compara.titulo)} a menos de ${radio}`;
          const ordenAreas = conArea.map((_, j) => j).sort((a, b) => porArea[b] - porArea[a]);
          const ordenCompara = segunda.features.map((_, i) => i).sort((a, b) => cercanos[a].metros - cercanos[b].metros);
          const geomEntrada = aMapa(conArea).map((f) => f.getGeometry());
          const geomCompara = aMapa(segunda.features).map((f) => f.getGeometry());
          onDatos({
            estado: "listo",
            tabla: {
              titulo: `Resultado: ${nombre(` de ${radio}`)} comparada con ${tituloCompara}`,
              pestana: `Por ${sinPrefijo(entrada.titulo).toLowerCase()}`,
              subtitulo: `Cuántos hay a menos de ${radio} de cada lugar. Quien está cerca de dos lugares figura en los dos`,
              columnas: [
                // la cantidad primero: con nombres largos sigue a la vista en el panel angosto
                { clave: "_dentro", etiqueta: etiquetaDentro, numerico: true },
                { clave: "_nombre", etiqueta: sinPrefijo(entrada.titulo) },
                // sin repetir el atributo que ya se muestra como nombre
                ...columnasEntrada.filter((c) => !conArea.some((f) => f.properties?.[c.clave] != null && String(f.properties[c.clave]) === nombreDe(f.properties, entrada.capa))),
              ],
              filas: ordenAreas.map((j) => ({ ...conArea[j].properties, _nombre: nombres[j], _dentro: porArea[j] })),
              geometrias: ordenAreas.map((j) => geomEntrada[j]),
              archivo: `influencia ${entrada.titulo} con ${compara.titulo}`,
              aviso,
            },
            otras: [
              {
                titulo: tituloCompara,
                pestana: sinPrefijo(compara.titulo),
                subtitulo: `El lugar más cercano a cada uno y a qué distancia está, en línea recta`,
                columnas: [
                  { clave: "_dentro", etiqueta: `A menos de ${radio}` },
                  { clave: "_cercano", etiqueta: `${sinPrefijo(entrada.titulo)} más cercano` },
                  { clave: "_metros", etiqueta: "Distancia", numerico: true, formato: (v) => formatoDistancia(Number(v)) },
                  ...columnasCompara,
                ],
                filas: ordenCompara.map((i) => ({
                  ...segunda.features[i].properties,
                  _dentro: cercanos[i].dentro ? "Sí" : "No",
                  _cercano: nombres[cercanos[i].indice] ?? "",
                  _metros: Math.round(cercanos[i].metros),
                })),
                geometrias: ordenCompara.map((i) => geomCompara[i]),
                archivo: `${compara.titulo} cerca de ${entrada.titulo}`,
                aviso: avisoTope(segunda.truncado, compara.titulo),
              },
            ],
          });

          const total = segunda.features.length;
          const sinNinguno = porArea.filter((n) => n === 0).length;
          const suma = porArea.reduce((a, b) => a + b, 0);
          const imprecisos = aproximados(segunda.features);
          // Proveedores cuyo domicilio solo se ubicó a nivel localidad: están todos en el centro de la localidad
          const enCentro = segunda.features.filter((f, i) => cercanos[i].dentro && f.properties?.precision === "localidad").length;
          return setEstado({
            tipo: "listo",
            numero: dentro.length,
            total,
            aviso:
              [
                aviso,
                avisoTope(segunda.truncado, compara.titulo),
                imprecisos > 0 && `${imprecisos.toLocaleString("es-AR")} de ${total.toLocaleString("es-AR")} tienen ubicación aproximada: tomá el resultado como una estimación.`,
              ].filter(Boolean).join(" ") || undefined,
            mensaje: (
              <>
                {tituloCompara}, el {total ? formatoNumero((dentro.length / total) * 100, 0) : 0} %, {dentro.length === 1 ? "está" : "están"} a menos de{" "}
                {radio} de {areas.length === 1 ? "" : "algún "}<b>{tituloEntrada}</b>.
              </>
            ),
            detalle: (
              <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
                <li>
                  {(areas.length - sinNinguno).toLocaleString("es-AR")} de {areas.length.toLocaleString("es-AR")} lugares tienen alguno cerca. La lista
                  dice cuántos tiene cada uno.
                </li>
                <li>La pestaña {sinPrefijo(compara.titulo)} muestra, para cada uno, el lugar más cercano y a qué distancia está, en línea recta.</li>
                {suma > dentro.length && (
                  <li>
                    Cada uno se cuenta una sola vez, aunque tenga varios lugares cerca. Por eso, si sumás la tabla, da {suma.toLocaleString("es-AR")}.
                  </li>
                )}
                {enCentro > 0 && (
                  <li>
                    {enCentro.toLocaleString("es-AR")} de los que están cerca {enCentro === 1 ? "figura" : "figuran"} en el centro de su localidad, porque su
                    domicilio no se pudo ubicar.
                  </li>
                )}
                <li>Las áreas y los que quedaron adentro están en el panel Capas, para verlos, descargarlos o quitarlos.</li>
              </ul>
            ),
          });
        }

        case "superposicion": {
          const segunda = await pedir(otra!);
          setEstado({ tipo: "corriendo", mensaje: "Superponiendo las capas…" });
          await esperar();
          const r = await superposicion(features, segunda.features, relacion, entrada.titulo, otra!.titulo, (n) =>
            setEstado({ tipo: "corriendo", mensaje: `Superponiendo: ${n.toLocaleString("es-AR")} de ${features.length.toLocaleString("es-AR")}…` }),
          );
          const avisos = [aviso, avisoTope(segunda.truncado, otra!.titulo)].filter(Boolean).join(" ") || undefined;
          return capa(`${RELACIONES[relacion]} con ${sinPrefijo(otra!.titulo) + detalleFiltro(otra!.capa)} - ${tituloEntrada}`, r, avisos);
        }

        case "distancias": {
          const puntos = destinoTipo === "puntos" ? destinos : [destinoCoordenada];
          const red = tipoDistancia === "red";
          const filas = await distancias(features, puntos, tipoDistancia, modo, (n) =>
            setEstado({ tipo: "corriendo", mensaje: `Calculando rutas: ${n.toLocaleString("es-AR")} de ${features.length.toLocaleString("es-AR")}…` }),
          );
          // Del más cercano al más lejano; los que no tienen ruta, al final
          const orden = (m: number) => (isNaN(m) ? Infinity : m);
          filas.sort((a, b) => orden(a.metros) - orden(b.metros) || 0);
          const avisoDistancia = [aviso, avisoPrecision(features)].filter(Boolean).join(" ") || undefined;
          const varios = puntos.length > 1;
          const columnas = await columnasDe(entrada);
          // Por calles, las líneas siguen el camino (los más cercanos, ver trazarRecorridos); el resto, recta
          // Desde el lugar marcado hasta cada uno (respeta las manos de las calles en ese sentido)
          const recorridos = filas.map((f) => (red && !isNaN(f.metros) ? { desde: puntos[f.destino], hasta: f.punto, modo } : undefined));
          const conRuta = recorridos.filter((r): r is Recorrido => !!r);
          const aTrazar = Math.min(conRuta.length, MAXIMO_TRAZADOS);
          const trazos = red
            ? await trazarRecorridos(conRuta, (n) =>
                setEstado({ tipo: "corriendo", mensaje: `Dibujando los caminos por calles: ${n.toLocaleString("es-AR")} de ${aTrazar.toLocaleString("es-AR")}…` }),
              )
            : [];
          let k = 0;
          const caminos = recorridos.map((r) => (r ? trazos[k++] : null));
          const trazados = caminos.filter(Boolean).length;
          const lineas: GFeatures = filas.map((f, i) => ({
            type: "Feature",
            geometry: { type: "LineString", coordinates: caminos[i] ?? [puntos[f.destino], f.punto] },
            properties: {
              nombre: nombreDe(features[f.origen].properties, entrada.capa),
              ...(varios && { destino: `Destino ${f.destino + 1}` }),
              distancia: formatoDistancia(f.metros),
              ...(red && { duracion: formatoDuracion(f.segundos), trazado: caminos[i] ? "Por calles" : "En línea recta (camino sin dibujar)" }),
            },
          }));
          const titulo = nombre(red ? ` por red vial (${MODOS[modo].toLowerCase()})` : " en línea recta");
          onResultado(titulo, aMapa(lineas), proceso);
          const geometrias = aMapa(features).map((f) => f.getGeometry());
          onDatos({
            estado: "listo",
            tabla: {
              titulo: `Resultado: ${titulo}`,
              subtitulo: red
                ? "Distancia y duración del recorrido por calles y rutas desde el lugar marcado, respetando las manos (OSRM, datos de OpenStreetMap)"
                : "Distancia en línea recta desde el lugar marcado",
              columnas: [
                { clave: "_distancia", etiqueta: "Distancia", numerico: true, formato: (v) => formatoDistancia(Number(v)) },
                ...(red ? [{ clave: "_duracion", etiqueta: "Duración", numerico: true, formato: (v: unknown) => formatoDuracion(Number(v)) }] : []),
                ...(varios ? [{ clave: "_destino", etiqueta: "Destino" }] : []),
                ...columnas,
              ],
              filas: filas.map((f) => ({
                ...features[f.origen].properties,
                _distancia: isNaN(f.metros) ? null : Math.round(f.metros),
                _duracion: f.segundos == null ? null : Math.round(f.segundos),
                _destino: `Destino ${f.destino + 1}`,
              })),
              geometrias: filas.map((f) => geometrias[f.origen]),
              ...(red && { recorridos }),
              archivo: `distancias ${entrada.titulo}`,
              aviso,
            },
          });
          return setEstado({
            tipo: "listo",
            aviso: avisoDistancia,
            numero: features.length,
            mensaje: (
              <>
                medidos{varios ? ` desde ${puntos.length} lugares` : ""}. El más cercano está a <b>{formatoDistancia(filas[0].metros)}</b>
                {filas.length > 1 && !isNaN(filas.at(-1)!.metros) && <> y el más lejano, a {formatoDistancia(filas.at(-1)!.metros)}</>}. La lista
                va del más cercano al más lejano.
              </>
            ),
            detalle: (
              <>
                Las líneas del mapa están en el panel Capas como <b>Resultado: {titulo}</b>.
                {red &&
                  (trazados === filas.length
                    ? " Siguen el camino por calles y rutas."
                    : trazados > 0
                      ? ` Los ${trazados.toLocaleString("es-AR")} más cercanos siguen el camino por calles; el resto va en línea recta punteada (su distancia sí es por calles). Para ver el camino de cualquiera, tocá su fila en la lista.`
                      : " No se pudieron dibujar los caminos: van en línea recta punteada, pero la distancia es por calles. Tocá una fila de la lista para volver a pedir su camino.")}
              </>
            ),
          });
        }

        case "llegada": {
          const { llegan, candidatos } = await llegada(features, lugar, minutos, modo, (n, total) =>
            setEstado({ tipo: "corriendo", mensaje: `Calculando rutas: ${n.toLocaleString("es-AR")} de ${total.toLocaleString("es-AR")}…` }),
          );
          const como = VIAJE[modo];
          if (!llegan.length)
            return setEstado({
              tipo: "error",
              mensaje: `Ninguno de los ${candidatos.toLocaleString("es-AR")} que están cerca llega en ${textoTiempo(minutos)} ${como}. Probá con más tiempo.`,
            });
          const titulo = nombre(` (${minutos} min ${como})`);
          // Los elementos que llegan, con su tiempo y su distancia, en el orden en que llegan
          const puntos: GFeatures = llegan.map((l, i) => ({
            ...features[l.indice],
            properties: {
              orden: i + 1,
              nombre: nombreDe(features[l.indice].properties, entrada.capa),
              duracion: formatoDuracion(l.segundos),
              distancia: formatoDistancia(l.metros),
              ...features[l.indice].properties,
            },
          }));
          onResultado(titulo, aMapa(puntos), proceso);
          const columnas = await columnasDe(entrada);
          const geometrias = aMapa(llegan.map((l) => features[l.indice])).map((f) => f.getGeometry());
          onDatos({
            estado: "listo",
            tabla: {
              titulo: `Resultado: ${titulo}`,
              subtitulo: `Tiempo y distancia del recorrido por calles y rutas hasta ${lugar[1].toFixed(5)}°, ${lugar[0].toFixed(5)}° (OSRM, datos de OpenStreetMap; sin tránsito)`,
              columnas: [
                { clave: "_duracion", etiqueta: "Llega en", numerico: true, formato: (v) => formatoDuracion(Number(v)) },
                { clave: "_distancia", etiqueta: "Distancia", numerico: true, formato: (v) => formatoDistancia(Number(v)) },
                ...columnas,
              ],
              filas: llegan.map((l) => ({
                ...features[l.indice].properties,
                _duracion: Math.round(l.segundos),
                _distancia: Math.round(l.metros),
              })),
              geometrias,
              recorridos: llegan.map((l) => ({ desde: l.punto, hasta: lugar, modo })),
              archivo: `tiempo de llegada ${entrada.titulo}`,
              aviso,
            },
          });
          return setEstado({
            tipo: "listo",
            numero: llegan.length,
            aviso: [aviso, avisoPrecision(llegan.map((l) => features[l.indice]))].filter(Boolean).join(" ") || undefined,
            mensaje: (
              <>
                {llegan.length === 1 ? "llega" : "llegan"} en menos de {textoTiempo(minutos)} {como}. El más rápido, en <b>{formatoDuracion(llegan[0].segundos)}</b>. La
                lista va del más rápido al más lento.
              </>
            ),
            detalle: (
              <>
                Son tiempos a velocidad habitual, sin tránsito ni cortes. Los puntos están en el panel Capas como <b>Resultado: {titulo}</b>.
              </>
            ),
          });
        }

        case "geometrias":
          return capa(nombre(` (${DERIVADAS[derivada].toLowerCase()})`), await derivadas(features, derivada), aviso);
      }
    } catch (e) {
      setEstado({ tipo: "error", mensaje: e instanceof Error ? e.message : "No se pudo completar el análisis." });
    }
  }

  // --- Vista ---

  if (!proceso) {
    return (
      <div ref={inicio} className="flex flex-col gap-3">
        <Titulo>Análisis geográfico</Titulo>
        {entradas.length > 0 && (
          <p className="m-0 text-xs text-tenue">
            ¿Qué querés saber? Se usa lo que está encendido en el panel Capas, con sus filtros:{" "}
            <b className="font-medium text-texto">{entradas.map(nombreCapa).join(" · ")}</b>.
          </p>
        )}
        {entradas.length === 0 && (
          <p className="m-0 flex gap-2 rounded-lg border border-sol/60 bg-sol/15 p-2.5 text-sm text-texto">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Primero encendé en el panel <b>Capas</b> lo que querés analizar{apagadas ? ` (hay ${apagadas} para elegir)` : ""}.
            </span>
          </p>
        )}
        <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0">
          {(Object.keys(PROCESOS) as Proceso[]).map((p) => {
            const Icono = ICONOS[p];
            return (
              <li key={p}>
                <button
                  type="button"
                  disabled={entradas.length === 0}
                  onClick={() => {
                    setProceso(p);
                    setEstado({ tipo: "inicial" });
                  }}
                  className={
                    `${reset} flex w-full cursor-pointer items-start gap-3 rounded-lg border border-borde p-2.5 text-left transition-colors ` +
                    "hover:border-acento/60 hover:bg-superficie focus-visible:outline-2 focus-visible:outline-acento disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"
                  }
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-acento/12 text-acento">
                    <Icono className="size-[1.125rem]" strokeWidth={2} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-texto">{PROCESOS[p].pregunta}</span>
                    <span className="block text-xs leading-snug text-tenue">{PROCESOS[p].ayuda}</span>
                    <span className="mt-0.5 block text-[0.7rem] text-tenue">{PROCESOS[p].nombre}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  const Icono = ICONOS[proceso];
  const corriendo = estado.tipo === "corriendo";
  const volver = () => {
    setProceso(null);
    setEstado({ tipo: "inicial" });
  };
  const selectorCapa = (valor: string | undefined, cambiar: (v: string) => void, opciones: Entrada[]) => (
    <select className={campo} value={valor} onChange={(e) => cambiar(e.target.value)}>
      {opciones.map((e) => (
        <option key={e.id} value={e.id}>
          {e.titulo + detalleFiltro(e.capa)}
        </option>
      ))}
    </select>
  );
  const opciones = <T extends string>(valores: Record<T, string>) =>
    (Object.keys(valores) as T[]).map((v) => (
      <option key={v} value={v}>
        {valores[v]}
      </option>
    ));

  return (
    <div ref={inicio} className="flex flex-col gap-3">
      <button type="button" onClick={volver} className={`${reset} inline-flex cursor-pointer items-center gap-1 self-start text-xs text-acento hover:underline`}>
        <ArrowLeft className="size-3.5" aria-hidden /> Análisis geográfico
      </button>
      <div className="flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-acento/12 text-acento">
          <Icono className="size-[1.125rem]" strokeWidth={2} aria-hidden />
        </span>
        <div>
          <h2 className="m-0 text-base leading-tight font-semibold text-texto">{PROCESOS[proceso].pregunta}</h2>
          <p className="m-0 text-xs text-tenue">{PROCESOS[proceso].ayuda}</p>
        </div>
      </div>

      {entradas.length === 0 ? (
        <p className="m-0 text-sm text-tenue">No hay nada encendido para analizar. Encendé una capa en el panel Capas.</p>
      ) : (
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            ejecutar();
          }}
        >
          {proceso === "influencia" ? (
            <>
              <Campo etiqueta="¿Cerca de qué?">{selectorCapa(entrada?.id, setReferenciaId, entradas)}</Campo>
              <Campo etiqueta="¿Qué querés contar?">
                <select className={campo} value={compara?.id ?? ""} onChange={(e) => setComparaId(e.target.value)}>
                  {otras.map((e) => (
                    <option key={e.id} value={e.id}>
                      {nombreCapa(e)}
                    </option>
                  ))}
                  <option value="">Nada, solo dibujar las áreas</option>
                </select>
              </Campo>
              {otras.length === 0 && (
                <p className="m-0 -mt-1 text-xs text-tenue">Para contar algo cerca, encendé otra capa en el panel Capas. Por ejemplo, Edificio de salud.</p>
              )}
            </>
          ) : (
            <Campo etiqueta={proceso === "llegada" ? "¿Quiénes?" : proceso === "distancias" ? "¿Desde dónde?" : "¿De qué capa?"}>
              {selectorCapa(entrada?.id, setEntradaId, entradas)}
            </Campo>
          )}

          {proceso === "conteo" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="m-0 size-4 accent-acento" checked={nuevaCapa} onChange={(e) => setNuevaCapa(e.target.checked)} />
              Guardar también los resultados como una capa
            </label>
          )}

          {proceso === "estadisticas" && (
            <>
              {(numericos.length > 0 || !campos) && (
              <>
              <Campo etiqueta="¿Qué dato?">
                <select className={campo} value={campoElegido?.atributo ?? CANTIDAD} onChange={(e) => setCampoSel(e.target.value)} disabled={!campos}>
                  {!campos && <option value="">Leyendo los campos…</option>}
                  {campos && operacionReal === "cuenta" && <option value={CANTIDAD}>Cantidad</option>}
                  {numericos.map((c) => (
                    <option key={c.atributo} value={c.atributo}>
                      {c.etiqueta}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="¿Qué calcular?">
                <select className={campo} value={operacionReal} onChange={(e) => setOperacion(e.target.value as Operacion)}>
                  {numericos.length || !campos ? opciones(OPERACIONES) : <option value="cuenta">{OPERACIONES.cuenta}</option>}
                </select>
              </Campo>
              </>
              )}
              <Campo etiqueta="¿Agrupado por qué?">
                <select className={campo} value={sumarizar} onChange={(e) => setSumarizar(e.target.value)} disabled={!campos}>
                  <option value="">Sin agrupar, solo el total</option>
                  {campos?.map((c) => (
                    <option key={c.atributo} value={c.atributo}>
                      {c.etiqueta}
                    </option>
                  ))}
                </select>
              </Campo>
            </>
          )}

          {proceso === "influencia" && (
            <>
              <div className="flex gap-2">
                <Campo etiqueta="¿A qué distancia?">
                  <input className={campo} inputMode="decimal" placeholder="500" value={distancia} onChange={(e) => setDistancia(e.target.value)} />
                </Campo>
                <Campo etiqueta="Unidad">
                  <select className={campo} value={unidad} onChange={(e) => setUnidad(e.target.value as typeof unidad)}>
                    <option value="meters">Metros</option>
                    <option value="kilometers">Kilómetros</option>
                  </select>
                </Campo>
              </div>
            </>
          )}

          {proceso === "superposicion" && (
            <>
              <Campo etiqueta="¿Comparada con qué zonas?">
                {otras.length ? (
                  selectorCapa(otra?.id, setOtraId, otras)
                ) : (
                  <span className="text-sm font-normal text-texto">Encendé una segunda capa en el panel Capas o calculá antes «¿Qué hay cerca?».</span>
                )}
              </Campo>
              <Campo etiqueta="¿Qué querés ver?">
                <select className={campo} value={relacion} onChange={(e) => setRelacion(e.target.value as Relacion)}>
                  {opciones(RELACIONES_TEXTO)}
                </select>
              </Campo>
            </>
          )}

          {(proceso === "distancias" || proceso === "llegada") && (
            <>
              <Campo etiqueta={proceso === "llegada" ? "¿A qué lugar?" : "¿Hasta dónde?"}>
                <select className={campo} value={destinoTipo} onChange={(e) => setDestinoTipo(e.target.value as typeof destinoTipo)}>
                  <option value="puntos">Lo marco en el mapa</option>
                  <option value="coordenada">Escribo las coordenadas</option>
                </select>
              </Campo>
              {destinoTipo === "puntos" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={botonSecundario} onClick={marcarDestinos} disabled={corriendo}>
                    <MapPinned className="size-4" aria-hidden /> {destinos.length ? "Volver a marcar" : "Marcar en el mapa"}
                  </button>
                  {destinos.length > 0 && (
                    <>
                      <span className="text-xs text-tenue">
                        {destinos.length === 1 ? `${destinos[0][1].toFixed(5)}°, ${destinos[0][0].toFixed(5)}°` : `${destinos.length} lugares`}
                      </span>
                      <button
                        type="button"
                        aria-label="Borrar los lugares marcados"
                        title="Borrar los lugares marcados"
                        onClick={() => (setDestinos([]), onBorrarMarca("Point"))}
                        className={`${reset} cursor-pointer text-tenue hover:text-texto`}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </>
                  )}
                  <span className="w-full text-xs text-tenue">
                    {proceso === "llegada"
                      ? destinos.length > 1
                        ? "Se usa el primer punto marcado."
                        : "Por ejemplo, el lugar de la emergencia o el punto de entrega."
                      : `Podés marcar hasta ${MAXIMO_DESTINOS} lugares.`}
                  </span>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Campo etiqueta="Longitud">
                    <input className={campo} inputMode="decimal" placeholder="-65.1023" value={lon} onChange={(e) => setLon(e.target.value)} />
                  </Campo>
                  <Campo etiqueta="Latitud">
                    <input className={campo} inputMode="decimal" placeholder="-43.3002" value={lat} onChange={(e) => setLat(e.target.value)} />
                  </Campo>
                </div>
              )}
              {proceso === "llegada" ? (
                <Campo etiqueta="¿En cuánto tiempo?">
                  <select className={campo} value={minutos} onChange={(e) => setMinutos(Number(e.target.value))}>
                    {TIEMPOS.map((t) => (
                      <option key={t} value={t}>
                        {textoTiempo(t)}
                      </option>
                    ))}
                  </select>
                </Campo>
              ) : (
                <Campo etiqueta="¿Cómo medir?">
                  <select className={campo} value={tipoDistancia} onChange={(e) => setTipoDistancia(e.target.value as typeof tipoDistancia)}>
                    <option value="recta">Línea recta</option>
                    <option value="red">Por calles y rutas</option>
                  </select>
                </Campo>
              )}
              {(tipoDistancia === "red" || proceso === "llegada") && (
                <Campo etiqueta="¿Cómo viajan?">
                  <select className={campo} value={modo} onChange={(e) => setModo(e.target.value as ModoTransporte)}>
                    {opciones(MODOS)}
                  </select>
                </Campo>
              )}
            </>
          )}

          {proceso === "geometrias" && (
            <Campo etiqueta="¿Por qué cambiarla?">
              <select className={campo} value={derivada} onChange={(e) => setDerivada(e.target.value as Derivada)}>
                {opciones(DERIVADAS)}
              </select>
            </Campo>
          )}

          {proceso === "llegada" && (
            <p className="m-0 text-xs text-tenue">
              Tiempos a velocidad habitual, sin tránsito ni cortes de ruta.
            </p>
          )}

          {proceso !== "llegada" && (
            <Campo etiqueta="¿En qué zona?">
              <select className={campo} value={area} onChange={(e) => setArea(e.target.value as AreaAnalisis)}>
                {AREAS.map((a) => (
                  <option key={a.valor} value={a.valor}>
                    {a.etiqueta}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          {proceso !== "llegada" && area === "dibujo" && (
            <div className="flex items-center gap-2">
              <button type="button" className={botonSecundario} onClick={dibujarArea} disabled={corriendo}>
                <PencilLine className="size-4" aria-hidden /> {areaDibujada ? "Volver a dibujar" : "Dibujar en el mapa"}
              </button>
              {areaDibujada && (
                <>
                  <span className="text-xs text-tenue">{formatoNumero(getArea(areaDibujada) / 1e6)} km²</span>
                  <button
                    type="button"
                    aria-label="Borrar área"
                    title="Borrar área"
                    onClick={() => (setAreaDibujada(null), onBorrarMarca("Polygon"))}
                    className={`${reset} cursor-pointer text-tenue hover:text-texto`}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </>
              )}
            </div>
          )}

          {/* Qué falta para calcular o, si está todo, qué se va a calcular */}
          {faltante ? (
            <p className="m-0 flex items-center gap-1.5 text-xs font-medium text-texto">
              <TriangleAlert className="size-3.5 shrink-0 text-meseta-2" aria-hidden /> {faltante}
            </p>
          ) : (
            frase && <p className="m-0 rounded-md bg-superficie px-2.5 py-2 text-xs leading-snug text-texto">{frase}</p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={botonSecundario} onClick={volver}>
              Volver
            </button>
            <button type="submit" className={botonPrimario} disabled={corriendo || faltante != null}>
              {corriendo && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {corriendo ? "Calculando…" : "Calcular"}
            </button>
          </div>
        </form>
      )}

      <div aria-live="polite" ref={salida}>
        {estado.tipo === "corriendo" && <p className="m-0 text-sm text-tenue">{estado.mensaje}</p>}
        {estado.tipo === "error" && (
          <p role="alert" className="m-0 flex gap-2 rounded-lg border border-meseta/50 bg-meseta/10 p-2.5 text-sm text-texto">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-meseta" aria-hidden />
            {estado.mensaje}
          </p>
        )}
        {estado.tipo === "listo" && (
          <section className="flex flex-col gap-1.5 rounded-lg border border-borde bg-superficie/60 p-2.5 text-sm">
            <h3 className="m-0 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-tenue uppercase">
              <Table className="size-3.5" aria-hidden /> Resultado
            </h3>
            {estado.numero != null && (
              <span className="text-3xl leading-none font-bold text-meseta-2 tabular-nums">
                {formatoNumero(estado.numero)}
                {estado.total != null && <span className="text-base font-medium text-tenue"> de {formatoNumero(estado.total)}</span>}
              </span>
            )}
            <p className="m-0">{estado.mensaje}</p>
            {estado.aviso && (
              <p className="m-0 flex gap-1.5 text-xs text-texto">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-meseta-2" aria-hidden />
                {estado.aviso}
              </p>
            )}
            {lista && (
              <button type="button" className={`${botonSecundario} self-start`} onClick={() => abrirDatos(lista)}>
                <Table className="size-4" aria-hidden /> Ver la lista
              </button>
            )}
            {estado.detalle && (
              <details className="text-xs text-tenue">
                <summary className="cursor-pointer text-acento">Cómo leer este resultado</summary>
                <div className="pt-1.5">{estado.detalle}</div>
              </details>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
