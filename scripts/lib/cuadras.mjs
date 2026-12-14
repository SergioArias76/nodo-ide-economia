// Cuadras numeradas de OpenStreetMap (addr:interpolation) y comparación de nombres de calles para ubicar un
// domicilio en ellas. La usan scripts/ubicar-por-cuadras-osm.mjs y scripts/ubicar-por-cuadras-provincias.mjs.
import { distanciaKm, palabras, sinAcentos } from "./calles.mjs";

export const entero = (s) => (/^\d{1,5}$/.test(s ?? "") ? Number(s) : null);
const clavePunto = (p) => `${p.lat.toFixed(7)},${p.lon.toFixed(7)}`;
// De la respuesta de Overpass a cuadras: { calle, desde, hasta, vereda, linea, centro }
export function leerCuadras(elements) {
  const numeros = new Map(); // punto → { calle, n }
  const tramos = [];
  for (const e of elements) {
    if (e.type !== "node" || !e.tags["addr:street"] || e.tags["addr:interpolation"]) continue;
    const n = entero(e.tags["addr:housenumber"]);
    if (n != null) numeros.set(clavePunto(e), { calle: e.tags["addr:street"], n });
  }
  for (const e of elements) {
    if (e.type !== "way" || !e.tags["addr:interpolation"] || !e.geometry) continue;
    // De un nodo numerado al siguiente
    let inicio = null;
    e.geometry.forEach((p, i) => {
      const num = numeros.get(clavePunto(p));
      if (!num) return;
      if (inicio && inicio.num.calle === num.calle && inicio.num.n !== num.n) {
        const linea = e.geometry.slice(inicio.i, i + 1);
        const [desde, hasta] = [inicio.num.n, num.n];
        tramos.push(desde < hasta ? { calle: num.calle, desde, hasta, linea } : { calle: num.calle, desde: hasta, hasta: desde, linea: linea.toReversed() });
        Object.assign(tramos.at(-1), { vereda: e.tags["addr:interpolation"], centro: linea[Math.floor(linea.length / 2)] });
      }
      inicio = { num, i };
    });
  }

  return tramos;
}

// Punto a lo largo de la cuadra, proporcional a la altura
export function enTramo(t, n) {
  const largos = t.linea.slice(1).map((p, i) => distanciaKm(t.linea[i], p));
  let resta = (largos.reduce((a, b) => a + b, 0) * (n - t.desde)) / (t.hasta - t.desde);
  for (const [i, l] of largos.entries()) {
    if (resta <= l || i === largos.length - 1) {
      const f = l ? Math.min(resta / l, 1) : 0, a = t.linea[i], b = t.linea[i + 1];
      return { lon: a.lon + f * (b.lon - a.lon), lat: a.lat + f * (b.lat - a.lat) };
    }
    resta -= l;
  }
}

// Cuadra sin numerar entre dos numeradas de la misma calle: el punto sale de la recta que une sus extremos.
// Solo si el salto es corto y el largo es razonable (en el Chubut, unas 100 alturas por cada 100 m)
const SALTO_MAXIMO = 210;
export function enSalto(tramosCalle, n) {
  const extremos = tramosCalle.flatMap((t) => [{ n: t.desde, ...t.linea[0] }, { n: t.hasta, ...t.linea.at(-1) }]);
  const abajo = extremos.filter((e) => e.n < n).sort((a, b) => b.n - a.n)[0];
  const arriba = extremos.filter((e) => e.n > n).sort((a, b) => a.n - b.n)[0];
  if (!abajo || !arriba || arriba.n - abajo.n > SALTO_MAXIMO) return null;
  const km = distanciaKm(abajo, arriba), porAltura = (km * 1000) / (arriba.n - abajo.n);
  if (porAltura < 0.5 || porAltura > 2) return null;
  const f = (n - abajo.n) / (arriba.n - abajo.n);
  return { lon: abajo.lon + f * (arriba.lon - abajo.lon), lat: abajo.lat + f * (arriba.lat - abajo.lat) };
}

export const mismoConjunto = (a, b) => palabras(a).sort().join(" ") === palabras(b).sort().join(" ");

// Palabras que cambian de qué calle se habla: tienen que estar en las dos o en ninguna. lib/calles.mjs toma
// "perito" por un título, pero "Perito Moreno" no es "Moreno", ni "Roca" es "Ferrocarril General Roca"
const DISTINTIVAS = ["perito", "ferrocarril", "ruta", "norte", "sur", "este", "oeste", "chacra", "codigo", "crucero", "fragata", "barrio", "joseph"];
export const PROVINCIAS = ["buenos aires", "catamarca", "chaco", "chubut", "cordoba", "corrientes", "entre rios", "formosa", "jujuy", "la pampa", "la rioja", "mendoza", "misiones", "neuquen", "rio negro", "salta", "san juan", "san luis", "santa cruz", "santa fe", "santiago del estero", "tucuman"];
const sueltas = (s) => sinAcentos(s).replace(/\(n\)/g, " norte ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/);
// Con grado en las dos, tiene que ser el mismo: "Tte. Lavalle" no es "General Lavalle"
const GRADOS = { teniente: /^(teniente|tte|tnte)$/, general: /^(general|gral|grl)$/, coronel: /^(coronel|cnel)$/, capitan: /^(capitan|cap)$/, almirante: /^(almirante|almte|alte)$/, sargento: /^(sargento|sgto)$/ };
export const grados = (s) => Object.keys(GRADOS).filter((g) => sueltas(s).some((t) => GRADOS[g].test(t)));
export const compatibles = (a, b) => DISTINTIVAS.every((d) => sueltas(a).includes(d) === sueltas(b).includes(d))
  && (!grados(a).length || !grados(b).length || grados(a).some((g) => grados(b).includes(g)));
