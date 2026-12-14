#!/usr/bin/env node
// Ubica por calle y altura, con la numeración de las cuadras de OpenStreetMap, los proveedores del Chubut que
// quedaron con una ubicación aproximada (altura estimada, calle sin altura, barrio o centro de la localidad).
//
// OpenStreetMap tiene numeradas unas 17.000 cuadras del Chubut (addr:interpolation: una línea por vereda,
// con la altura en cada esquina). Nominatim no siempre las devuelve, porque exige el nombre de la calle casi
// exacto; acá se bajan todas con una consulta a Overpass y se comparan los nombres con lib/calles.mjs.
//
// Uso (con el stack levantado, desde la raíz del repo):
//   node scripts/ubicar-por-cuadras-osm.mjs             # mide el error y muestra qué cambiaría; no toca la base
//   node scripts/ubicar-por-cuadras-osm.mjs --aplicar   # además guarda las correcciones
//   node scripts/ubicar-por-cuadras-osm.mjs --bajar     # vuelve a bajar las cuadras (si no, usa las guardadas)
//
// Datos © colaboradores de OpenStreetMap (ODbL).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { calleEquivalente, callesDe, distanciaKm, palabras, sinAcentos } from "./lib/calles.mjs";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const SALIDA = `${RAIZ}datos/geocodificacion`;
const CUADRAS = `${SALIDA}/cuadras-osm.json`;
const OVERPASS = "https://overpass-api.de/api/interpreter";
const AGENTE = "nodo-ide-economia-chubut/1.0 (+https://github.com/SergioArias76/nodo-ide-economia)";
const CONSULTA = `[out:json][timeout:170];
area["ISO3166-2"="AR-U"]->.a;
(way["addr:interpolation"](area.a);node["addr:housenumber"](area.a);way["addr:housenumber"](area.a););
out tags geom;`;
const KM_MISMA_LOCALIDAD = 4; // una cuadra es de la localidad de los proveedores exactos que tiene cerca
const KM_AMBIGUO = 0.15; // dos cuadras candidatas más lejos que esto: no se sabe cuál es

const APLICAR = process.argv.includes("--aplicar");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function psql(sql) {
  const r = spawnSync("docker", ["compose", "exec", "-T", "postgis", "psql", "-U", "ide_admin", "-d", "ide", "-v", "ON_ERROR_STOP=1", "-At"], {
    cwd: RAIZ, input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout;
}

// --- Cuadras numeradas ---

async function bajar() {
  for (let intento = 1; ; intento++) {
    const r = await fetch(OVERPASS, { method: "POST", headers: { "User-Agent": AGENTE }, body: new URLSearchParams({ data: CONSULTA }), signal: AbortSignal.timeout(240_000) }).catch((e) => e);
    if (r.ok) {
      const d = await r.json();
      if (!d.remark && d.elements.length) return d; // "remark": Overpass cortó por tiempo y la respuesta está incompleta
    }
    if (intento === 4) throw new Error("Overpass no respondió; probá más tarde");
    console.log("Overpass está ocupado, reintento en 30 s…");
    await esperar(30_000);
  }
}
mkdirSync(SALIDA, { recursive: true });
if (process.argv.includes("--bajar") || !existsSync(CUADRAS)) {
  console.log("Bajando las cuadras numeradas del Chubut de OpenStreetMap…");
  writeFileSync(CUADRAS, JSON.stringify(await bajar()));
}
const { elements } = JSON.parse(readFileSync(CUADRAS, "utf8"));

const entero = (s) => (/^\d{1,5}$/.test(s ?? "") ? Number(s) : null);
const clavePunto = (p) => `${p.lat.toFixed(7)},${p.lon.toFixed(7)}`;
const numeros = new Map(); // punto → { calle, n }
const tramos = []; // { calle, desde, hasta, vereda, linea, centro }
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

// Punto a lo largo de la cuadra, proporcional a la altura
function enTramo(t, n) {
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

// --- Proveedores ---

const proveedores = JSON.parse(psql(`SELECT coalesce(json_agg(row_to_json(t)), '[]') FROM (
  SELECT p.cuit, d.domicilio_orig, d.calle, d.altura, d.localidad, d.departamento, d.provincia, d.precision, d.fuente_geo,
         ST_X(d.geom) AS lon, ST_Y(d.geom) AS lat
  FROM proveedores.proveedor p JOIN proveedores.domicilio d ON d.proveedor_id = p.id
  WHERE d.provincia = 'Chubut' AND p.cuit IS NOT NULL ORDER BY p.cuit) t`));

// Playa Unión es parte del municipio de Rawson y los domicilios usan los dos nombres
const localidadDe = (s) => sinAcentos(s ?? "").replace(/^playa union$/, "rawson");
const exactos = proveedores.filter((p) => p.precision === "calle_altura");

// Localidad de cada cuadra: la de la mayoría de los cinco proveedores exactos más cercanos. Se busca por
// celdas de ~4 km para no comparar todas con todos
const celda = (p) => [Math.floor(p.lat / 0.04), Math.floor(p.lon / 0.055)];
const celdas = new Map();
for (const p of exactos) {
  const k = celda(p).join();
  if (!celdas.has(k)) celdas.set(k, []);
  celdas.get(k).push(p);
}
const porLocalidad = new Map(); // localidad → calle → tramos
for (const t of tramos) {
  const [f, c] = celda(t.centro);
  const cerca = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => celdas.get([f + i, c + j].join()) ?? []))
    .map((p) => ({ l: localidadDe(p.localidad), km: distanciaKm(p, t.centro) }))
    .filter((x) => x.km <= KM_MISMA_LOCALIDAD).sort((a, b) => a.km - b.km).slice(0, 5);
  if (!cerca.length) continue;
  const votos = Map.groupBy(cerca, (x) => x.l);
  const l = [...votos].sort((a, b) => b[1].length - a[1].length)[0][0];
  if (!porLocalidad.has(l)) porLocalidad.set(l, new Map());
  const calles = porLocalidad.get(l);
  if (!calles.has(t.calle)) calles.set(t.calle, []);
  calles.get(t.calle).push(t);
}

// Cuadra sin numerar entre dos numeradas de la misma calle: el punto sale de la recta que une sus extremos.
// Solo si el salto es corto y el largo es razonable (en el Chubut, unas 100 alturas por cada 100 m)
const SALTO_MAXIMO = 210;
function enSalto(tramosCalle, n) {
  const extremos = tramosCalle.flatMap((t) => [{ n: t.desde, ...t.linea[0] }, { n: t.hasta, ...t.linea.at(-1) }]);
  const abajo = extremos.filter((e) => e.n < n).sort((a, b) => b.n - a.n)[0];
  const arriba = extremos.filter((e) => e.n > n).sort((a, b) => a.n - b.n)[0];
  if (!abajo || !arriba || arriba.n - abajo.n > SALTO_MAXIMO) return null;
  const km = distanciaKm(abajo, arriba), porAltura = (km * 1000) / (arriba.n - abajo.n);
  if (porAltura < 0.5 || porAltura > 2) return null;
  const f = (n - abajo.n) / (arriba.n - abajo.n);
  return { lon: abajo.lon + f * (arriba.lon - abajo.lon), lat: abajo.lat + f * (arriba.lat - abajo.lat) };
}

const mismoConjunto = (a, b) => palabras(a).sort().join(" ") === palabras(b).sort().join(" ");

// Palabras que cambian de qué calle se habla: tienen que estar en las dos o en ninguna. lib/calles.mjs toma
// "perito" por un título, pero "Perito Moreno" no es "Moreno", ni "Roca" es "Ferrocarril General Roca"
const DISTINTIVAS = ["perito", "ferrocarril", "ruta", "norte", "sur", "este", "oeste", "chacra", "codigo", "crucero", "fragata", "barrio", "joseph"];
const PROVINCIAS = ["buenos aires", "catamarca", "chaco", "chubut", "cordoba", "corrientes", "entre rios", "formosa", "jujuy", "la pampa", "la rioja", "mendoza", "misiones", "neuquen", "rio negro", "salta", "san juan", "san luis", "santa cruz", "santa fe", "santiago del estero", "tucuman"];
const sueltas = (s) => sinAcentos(s).replace(/\(n\)/g, " norte ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/);
// Con grado en las dos, tiene que ser el mismo: "Tte. Lavalle" no es "General Lavalle"
const GRADOS = { teniente: /^(teniente|tte|tnte)$/, general: /^(general|gral|grl)$/, coronel: /^(coronel|cnel)$/, capitan: /^(capitan|cap)$/, almirante: /^(almirante|almte|alte)$/, sargento: /^(sargento|sgto)$/ };
const grados = (s) => Object.keys(GRADOS).filter((g) => sueltas(s).some((t) => GRADOS[g].test(t)));
const compatibles = (a, b) => DISTINTIVAS.every((d) => sueltas(a).includes(d) === sueltas(b).includes(d))
  && (!grados(a).length || !grados(b).length || grados(a).some((g) => grados(b).includes(g)));

// Barrio que nombra el domicilio ("B° J. NEWBERY", "BARRIO : VILLA ITALIA"), sin lo que viene detrás
const barrioDe = (d) => /(?:\bbarrio\b|\bB[º°ª]|\sB\.?\s)\s*[:.]?\s*([a-zñáéíóú. ]{4,}?)(?=\s*(?:-|\d|\bnro\b|\bpiso\b|\bdpto\b|\bcasa\b|\bkm\b|$))/i.exec(d ?? "")?.[1].trim();
const buscados = new Map();
async function centroBarrio(barrio, localidad) {
  const k = `${barrio}|${localidad}`;
  if (!buscados.has(k)) {
    await esperar(1100); // Nominatim: una consulta por segundo
    const q = new URLSearchParams({ q: `Barrio ${barrio}, ${localidad}, Chubut, Argentina`, format: "jsonv2", limit: "1" });
    const [x] = await fetch(`https://nominatim.openstreetmap.org/search?${q}`, { headers: { "User-Agent": AGENTE } }).then((r) => r.json()).catch(() => []);
    buscados.set(k, x && ["suburb", "neighbourhood", "quarter", "residential"].includes(x.addresstype) ? { lon: Number(x.lon), lat: Number(x.lat) } : null);
  }
  return buscados.get(k);
}
const KM_BARRIO = 2;

// Punto del domicilio, o el motivo por el que no se puede ubicar
function ubicar(p) {
  const n = entero(String(p.altura ?? "").trim());
  if (!n) return { motivo: "sin altura" };
  const calles = porLocalidad.get(localidadDe(p.localidad));
  if (!calles) return { motivo: "localidad sin cuadras numeradas" };
  // Vale lo que declaró el proveedor: d.calle puede venir de una búsqueda anterior que se equivocó de calle
  // Con dos nombres puede ser una esquina o una calle como "López y Planes": se busca entero
  const pedida = p.domicilio_orig ? callesDe(p.domicilio_orig).join(" y ") : p.calle;
  if (!pedida || (p.domicilio_orig && !new RegExp(`\\b0*${n}\\b`).test(p.domicilio_orig))) return { motivo: "domicilio que no se entiende" };
  // Primero las que tienen las mismas palabras; si no hay, las equivalentes (abreviaturas, errores de una letra)
  const posibles = [...calles.keys()].filter((c) => compatibles(pedida, c));
  let nombres = posibles.filter((c) => mismoConjunto(c, pedida));
  // "Mendoza" es la provincia, no "Teniente Fernando Mendoza"
  if (!nombres.length && !PROVINCIAS.includes(sinAcentos(pedida))) nombres = posibles.filter((c) => calleEquivalente(pedida, c));
  if (!nombres.length) return { motivo: "calle sin cuadras numeradas" };
  const enRango = nombres.flatMap((c) => calles.get(c)).filter((t) => n >= t.desde && n <= t.hasta && t.hasta - t.desde <= 250);
  if (!enRango.length) {
    const puntos = nombres.map((c) => ({ calle: c, ...enSalto(calles.get(c), n) })).filter((x) => x.lat);
    if (!puntos.length) {
      // La calle es esa, pero la altura cae un poco más allá de lo numerado. Si hoy está lejos de su calle, se
      // lleva al extremo más próximo; si ya está en ella, se deja
      const suyos = nombres.flatMap((c) => calles.get(c));
      const extremos = suyos.flatMap((t) => [{ n: t.desde, ...t.linea[0] }, { n: t.hasta, ...t.linea.at(-1) }]).sort((a, b) => Math.abs(a.n - n) - Math.abs(b.n - n));
      const minimo = Math.abs(extremos[0].n - n), candidatos = extremos.filter((e) => Math.abs(e.n - n) <= minimo + 2);
      const lejos = suyos.every((t) => distanciaKm(t.centro, p) > 0.5);
      if (nombres.length === 1 && minimo <= 300 && lejos && candidatos.every((e) => distanciaKm(e, extremos[0]) <= KM_AMBIGUO))
        return { punto: { calle: nombres[0], lon: extremos[0].lon, lat: extremos[0].lat }, estimado: "calle" };
      return { motivo: "altura fuera de las cuadras numeradas" };
    }
    if (puntos.some((a) => distanciaKm(a, puntos[0]) > KM_AMBIGUO)) return { motivo: "ambiguo: calle y altura repetidas" };
    return { punto: puntos[0], estimado: true };
  }
  const par = n % 2 ? "odd" : "even";
  const deSuVereda = enRango.filter((t) => t.vereda === par || t.vereda === "all");
  const puntos = (deSuVereda.length ? deSuVereda : enRango).map((t) => ({ ...enTramo(t, n), calle: t.calle }));
  // La misma calle y altura en dos lugares ("San Martín" y "San Martín Norte", barrios con la misma calle)
  if (puntos.some((a) => puntos.some((b) => distanciaKm(a, b) > KM_AMBIGUO))) return { motivo: "ambiguo: calle y altura repetidas" };
  return { punto: puntos[0] };
}

// --- Control: ¿cuánto se aparta de los que ya estaban bien ubicados? ---

const metros = (lista) => {
  const d = lista.sort((a, b) => a - b), q = (f) => Math.round(d[Math.floor((d.length - 1) * f)] ?? NaN);
  const menos = (m) => `${((100 * d.filter((x) => x <= m).length) / d.length).toFixed(1)} %`;
  return `${d.length} · mediana ${q(0.5)} m · 90 %: ${q(0.9)} m · a menos de 100 m: ${menos(100)} · a más de 1 km: ${d.filter((x) => x > 1000).length}`;
};
console.log(`${tramos.length} cuadras numeradas en ${porLocalidad.size} localidades\n`);
console.log("Control con los proveedores que ya tenían calle y altura exactas (distancia entre los dos métodos):");
for (const [fuente, lista] of Map.groupBy(exactos, (p) => p.fuente_geo.split("/")[0])) {
  const d = lista.map((p) => ({ p, r: ubicar(p) })).filter((x) => x.r.punto && !x.r.estimado).map((x) => ({ ...x, m: distanciaKm(x.p, x.r.punto) * 1000 }));
  console.log(`  ${fuente} (${lista.length}): ${metros(d.map((x) => x.m))}`);
  if (process.argv.includes("--detalle")) for (const x of d.sort((a, b) => b.m - a.m).slice(0, 25)) console.log(`     ${Math.round(x.m)} m · ${x.p.calle} ${x.p.altura}, ${x.p.localidad} → ${x.r.punto.calle}`);
}

// Control de las cuadras sin numerar: se esconde una cuadra conocida y se calcula su centro con las vecinas
const errores = [];
for (const calles of porLocalidad.values()) for (const lista of calles.values()) for (const t of lista) {
  const n = Math.round((t.desde + t.hasta) / 2);
  const punto = enSalto(lista.filter((o) => o.hasta < t.desde || o.desde > t.hasta), n);
  if (punto) errores.push(distanciaKm(punto, enTramo(t, n)) * 1000);
}
console.log(`  cuadras sin numerar, calculadas con las vecinas: ${metros(errores)}`);

// --- Los que tienen ubicación aproximada ---

const APROXIMADAS = ["calle_altura_interpolada", "calle_altura_sin_validar", "calle_sin_altura", "esquina", "barrio", "localidad", "provincia"];
const corregidos = [];
const motivos = new Map();
console.log("\nCon ubicación aproximada (cuántos se ubican y cuánto se mueven):");
for (const [precision, lista] of Map.groupBy(proveedores.filter((p) => APROXIMADAS.includes(p.precision)), (p) => p.precision)) {
  const movidos = [], estimados = [];
  for (const p of lista) {
    let { punto, motivo, estimado } = ubicar(p);
    // Los que se mueven mucho se controlan: un emparejamiento flojo en una ciudad con nombres repetidos no
    // alcanza, y si el domicilio nombra un barrio, el punto tiene que caer cerca
    if (punto && distanciaKm(p, punto) > 1) {
      const barrio = barrioDe(p.domicilio_orig), declarada = callesDe(p.domicilio_orig ?? "").join(" y ").replace(/irigoyen/i, "Yrigoyen");
      const centro = barrio ? await centroBarrio(barrio, p.localidad) : null;
      if (centro && distanciaKm(centro, punto) > KM_BARRIO) [punto, motivo] = [null, "el barrio declarado queda lejos"];
      else if (!centro && localidadDe(p.localidad) === "comodoro rivadavia" && distanciaKm(p, punto) > 3
          && (barrio || !mismoConjunto(declarada, punto.calle) || grados(declarada).join() !== grados(punto.calle).join()))
        [punto, motivo] = [null, "nombre dudoso en Comodoro, que repite calles entre zonas"];
    }
    if (!punto) { motivos.set(motivo, (motivos.get(motivo) ?? 0) + 1); continue; }
    (estimado ? estimados : movidos).push(distanciaKm(p, punto) * 1000);
    corregidos.push({
      cuit: p.cuit, domicilio_orig: p.domicilio_orig ?? "", calle: punto.calle, altura: p.altura, localidad: p.localidad,
      departamento: p.departamento, provincia: p.provincia, ...(estimado === "calle" ? { precision: "calle_sin_altura", fuente_geo: "osm/cuadras-calle" } : estimado ? { precision: "calle_altura_interpolada", fuente_geo: "osm/cuadras-vecinas" } : { precision: "calle_altura", fuente_geo: "osm/cuadras" }),
      lon: punto.lon, lat: punto.lat, antes: precision, calle_antes: p.calle, metros: Math.round(distanciaKm(p, punto) * 1000),
    });
  }
  const cuanto = (l) => (l.length ? ` (se mueven ${metros(l).split(" · ").slice(1, 3).join(", ")})` : "");
  console.log(`  ${precision}, ${lista.length}: exactos ${movidos.length}${cuanto(movidos)} · estimados ${estimados.length}${cuanto(estimados)}`);
}
console.log(`  Total: ${corregidos.length}`);
console.log("No se pueden ubicar:", Object.fromEntries([...motivos].sort((a, b) => b[1] - a[1])));

const archivo = `${SALIDA}/correcciones-cuadras-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(archivo, JSON.stringify(corregidos, null, 1));
console.log(`Detalle: ${archivo}`);

if (!APLICAR) {
  console.log("\nNo se tocó la base. Para guardar las correcciones: --aplicar");
  process.exit(0);
}

// Igual que scripts/geocodificar-domicilios.mjs: quedan en domicilio_correccion, que la carga del padrón vuelve
// a aplicar. Lo marcado a mano no se pisa
const json = JSON.stringify(corregidos);
if (json.includes("$correcciones$")) throw new Error("Texto inesperado en los datos");
psql(`BEGIN;
  INSERT INTO proveedores.domicilio_correccion
    (cuit, domicilio_orig, calle, altura, localidad, departamento, provincia, precision, fuente_geo, geom, actualizado_en)
  SELECT cuit, domicilio_orig, calle, altura, localidad, departamento, provincia, precision, fuente_geo,
         ST_SetSRID(ST_MakePoint(lon, lat), 4326), now()
  FROM json_to_recordset($correcciones$${json}$correcciones$) AS t(
    cuit text, domicilio_orig text, calle text, altura text, localidad text, departamento text,
    provincia text, precision text, fuente_geo text, lon float8, lat float8)
  ON CONFLICT (cuit) DO UPDATE SET
    domicilio_orig = EXCLUDED.domicilio_orig, calle = EXCLUDED.calle, altura = EXCLUDED.altura,
    localidad = EXCLUDED.localidad, departamento = EXCLUDED.departamento, provincia = EXCLUDED.provincia,
    precision = EXCLUDED.precision, fuente_geo = EXCLUDED.fuente_geo, geom = EXCLUDED.geom, actualizado_en = now()
  WHERE domicilio_correccion.precision <> 'manual';
  UPDATE proveedores.domicilio d
  SET calle = c.calle, altura = c.altura, precision = c.precision, fuente_geo = c.fuente_geo, geom = c.geom
  FROM proveedores.domicilio_correccion c JOIN proveedores.proveedor p ON p.cuit = c.cuit
  WHERE d.proveedor_id = p.id AND coalesce(d.domicilio_orig, '') = c.domicilio_orig AND c.fuente_geo LIKE 'osm/cuadras%';
  COMMIT;`);
console.log(`\n${corregidos.length} correcciones guardadas en proveedores.domicilio_correccion y aplicadas.`);
