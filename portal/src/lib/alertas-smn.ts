// Alertas meteorológicas vigentes del Servicio Meteorológico Nacional que tocan el Chubut. Solo del servidor
// (lo usa app/api/alertas). El SMN publica un listado con un enlace por alerta a un documento CAP 1.2 (el
// estándar de alertas de la OMM) que trae el polígono del área afectada; acá se juntan en un GeoJSON chico.
// El listado era RSS y en diciembre de 2026 pasó a ser HTML: se buscan los enlaces en el texto, sea cual sea
// el formato. Si no se puede leer, es un error: nunca se informa "sin alertas" sin haberlo comprobado.
// Licencia de los datos: CC BY 4.0, Servicio Meteorológico Nacional.

import { booleanIntersects, multiPolygon, polygon } from "@turf/turf";
import limite from "./limite-chubut.json";

const FEED = "https://ssl.smn.gob.ar/CAP/AR.php";
// Solo se siguen enlaces del propio SMN, aunque el feed traiga otros
const PREFIJO_CAP = "https://ssl.smn.gob.ar/feeds/CAP/";
const MINUTOS = 10;
const MINUTOS_RESPALDO = 60; // si el SMN no responde, hasta cuándo valen las últimas alertas leídas
const SIMULTANEOS = 8;
// Recuadro del Chubut (oeste, sur, este, norte): descarte rápido antes de cruzar con el límite provincial
const CHUBUT = [-72.3, -46.1, -63.4, -41.9];
const LIMITE = multiPolygon(limite.geometria.coordinates as number[][][][]);

const NIVELES: Record<string, { nivel: string; orden: number }> = {
  Minor: { nivel: "Amarillo", orden: 1 },
  Moderate: { nivel: "Amarillo", orden: 1 },
  Severe: { nivel: "Naranja", orden: 2 },
  Extreme: { nivel: "Rojo", orden: 3 },
};

type Alerta = {
  type: "Feature";
  geometry: { type: "Polygon"; coordinates: number[][][] };
  properties: Record<string, string | number>;
};
export type Alertas = { type: "FeatureCollection"; features: Alerta[]; actualizado: string; total_pais: number };

const decodificar = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

const campo = (xml: string, nombre: string) => {
  const m = new RegExp(`<${nombre}>([\\s\\S]*?)</${nombre}>`).exec(xml);
  return m ? decodificar(m[1]) : "";
};

const fecha = (iso: string) =>
  iso
    ? new Date(iso).toLocaleString("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }) + " h"
    : "";

async function texto(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), cache: "no-store", headers: { "User-Agent": "NodoIDE-Economia-Chubut/1.0" } });
  if (!r.ok) throw Object.assign(new Error(`El SMN respondió ${r.status}`), { estado: r.status });
  return r.text();
}

// Un documento CAP, con un reintento. null: el SMN ya lo retiró (404)
async function documento(url: string): Promise<string | null> {
  for (let intento = 1; ; intento++) {
    try {
      const xml = await texto(url);
      if (!/<(cap:)?alert[\s>]/.test(xml)) throw new Error("La respuesta no es un documento CAP");
      return xml.replace(/<(\/?)cap:/g, "<$1"); // los avisos a corto plazo usan el prefijo "cap:"
    } catch (e) {
      if ((e as { estado?: number }).estado === 404) return null;
      if (intento === 2) throw e;
    }
  }
}

// "lat,lon lat,lon ..." (CAP) → anillo GeoJSON [lon, lat], cerrado
function anillo(polygon: string) {
  const puntos = polygon
    .trim()
    .split(/\s+/)
    .map((p) => p.split(",").map(Number))
    .filter((p) => p.length === 2 && p.every((n) => !isNaN(n)))
    .map(([lat, lon]) => [lon, lat]);
  if (puntos.length < 3) return null;
  const [a, z] = [puntos[0], puntos[puntos.length - 1]];
  if (a[0] !== z[0] || a[1] !== z[1]) puntos.push(a);
  return puntos;
}

const tocaChubut = (r: number[][]) => {
  const lons = r.map((p) => p[0]), lats = r.map((p) => p[1]);
  const cerca = Math.min(...lons) <= CHUBUT[2] && Math.max(...lons) >= CHUBUT[0] && Math.min(...lats) <= CHUBUT[3] && Math.max(...lats) >= CHUBUT[1];
  return cerca && booleanIntersects(polygon([r]), LIMITE);
};

function leerCap(xml: string, enlace: string, ahora: number): Alerta[] {
  if (campo(xml, "msgType") === "Cancel") return [];
  const vence = campo(xml, "expires");
  if (vence && new Date(vence).getTime() < ahora) return [];
  const severidad = NIVELES[campo(xml, "severity")] ?? NIVELES.Moderate;
  const evento = campo(xml, "event") || campo(xml, "headline");
  const propiedades = {
    // "nombre" es el título de la ficha de consulta del visor
    nombre: `${evento} (nivel ${severidad.nivel.toLowerCase()})`,
    evento,
    nivel: severidad.nivel,
    desde: fecha(campo(xml, "onset") || campo(xml, "effective")),
    hasta: fecha(vence),
    descripcion: campo(xml, "description"),
    recomendaciones: campo(xml, "instruction"),
    fuente: "Servicio Meteorológico Nacional",
    enlace: campo(xml, "web") || "https://www.smn.gob.ar/alertas",
    documento_cap: enlace,
  };
  return [...xml.matchAll(/<polygon>([\s\S]*?)<\/polygon>/g)]
    .map((m) => anillo(m[1]))
    .filter((r): r is number[][] => r != null && tocaChubut(r))
    .map((r) => ({ type: "Feature", geometry: { type: "Polygon", coordinates: [r] }, properties: propiedades }));
}

let guardadas: { valor: Alertas; leidas: number } | null = null;

export async function leerAlertas(): Promise<Alertas> {
  const antiguedad = guardadas ? Date.now() - guardadas.leidas : Infinity;
  if (guardadas && antiguedad < MINUTOS * 60_000) return guardadas.valor;
  try {
    const feed = await texto(FEED);
    const enlaces = [...new Set([...feed.matchAll(/https:\/\/[^\s"'<>]+\.xml/g)].map((m) => decodificar(m[0])).filter((u) => u.startsWith(PREFIJO_CAP)))];
    // Sin enlaces solo se acepta un RSS vacío; cualquier otra cosa es un cambio de formato o un bloqueo
    if (!enlaces.length && (!/<rss[\s>]/.test(feed) || /<item[\s>]/.test(feed))) throw new Error("No se reconoce el listado de alertas del SMN");
    const ahora = Date.now();
    const features: Alerta[] = [];
    let sinLeer = 0;
    // De a pocas por vez, para no saturar al SMN
    for (let i = 0; i < enlaces.length; i += SIMULTANEOS) {
      const lote = await Promise.all(enlaces.slice(i, i + SIMULTANEOS).map((u) => documento(u).then((x) => (x ? leerCap(x, u, ahora) : [])).catch(() => (sinLeer++, []))));
      features.push(...lote.flat());
    }
    // Con alguna sin leer no se puede asegurar que no haya ninguna sobre el Chubut
    if (sinLeer && !features.length) throw new Error(`No se pudieron leer ${sinLeer} de ${enlaces.length} alertas`);
    if (sinLeer) console.warn(`alertas: ${sinLeer} de ${enlaces.length} sin leer`);
    // Las más graves arriba
    const orden = (f: Alerta) => Object.values(NIVELES).find((n) => n.nivel === f.properties.nivel)?.orden ?? 0;
    features.sort((a, b) => orden(a) - orden(b));
    const valor: Alertas = { type: "FeatureCollection", features, actualizado: new Date().toISOString(), total_pais: enlaces.length };
    guardadas = { valor, leidas: Date.now() };
    return valor;
  } catch (e) {
    // Si el SMN no responde, las últimas leídas, si son recientes y había alguna
    if (guardadas?.valor.features.length && antiguedad < MINUTOS_RESPALDO * 60_000) return guardadas.valor;
    throw e;
  }
}
