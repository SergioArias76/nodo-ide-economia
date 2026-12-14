#!/usr/bin/env node
// Como ubicar-por-cuadras-osm.mjs, para los proveedores de otras provincias que siguen con una ubicación
// aproximada y tienen altura y localidad. Usa las cuadras numeradas y también los números sueltos (edificios y
// comercios con dirección). En el conurbano los partidos vecinos repiten nombres de calles, así que el punto tiene
// que caer en el partido o departamento del proveedor.
//
// Uso (con el stack levantado, desde la raíz del repo; antes, preparar los datos con extraer-numeracion-osm.sh):
//   node scripts/ubicar-por-cuadras-provincias.mjs             # mide y muestra; no toca la base
//   node scripts/ubicar-por-cuadras-provincias.mjs --aplicar   # además guarda las correcciones
//
// Datos © colaboradores de OpenStreetMap (ODbL), del extracto de Geofabrik.
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { calleEquivalente, callesDe, distanciaKm, sinAcentos } from "./lib/calles.mjs";
import { compatibles, enSalto, enTramo, entero, leerCuadras, mismoConjunto, PROVINCIAS } from "./lib/cuadras.mjs";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const SALIDA = `${RAIZ}datos/geocodificacion`;
const OSM = `${RAIZ}datos/osm`;
const GEOREF = "https://apis.datos.gob.ar/georef/api/ubicacion";
const AGENTE = "nodo-ide-economia-chubut/1.0 (+https://github.com/SergioArias76/nodo-ide-economia)";
const KM = 10; // radio alrededor del centro de la localidad
const KM_AMBIGUO = 0.15;
const CONTROL = 25; // proveedores exactos por localidad que se calculan igual, para medir el error

const APLICAR = process.argv.includes("--aplicar");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(SALIDA, { recursive: true });

function psql(sql) {
  const r = spawnSync("docker", ["compose", "exec", "-T", "postgis", "psql", "-U", "ide_admin", "-d", "ide", "-v", "ON_ERROR_STOP=1", "-At"], {
    cwd: RAIZ, input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout;
}

// Partido o departamento de cada punto, según Georef (de a 500 por pedido)
async function departamentos(puntos) {
  const salida = [];
  for (let i = 0; i < puntos.length; i += 500) {
    const cuerpo = JSON.stringify({ ubicaciones: puntos.slice(i, i + 500).map((p) => ({ lat: p.lat, lon: p.lon })) });
    for (let k = 1; ; k++) {
      const r = await fetch(GEOREF, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": AGENTE }, body: cuerpo, signal: AbortSignal.timeout(90_000) }).catch(() => null);
      if (r?.ok) { salida.push(...(await r.json()).resultados.map((x) => `${sinAcentos(x.ubicacion.provincia.nombre ?? "")}|${sinAcentos(x.ubicacion.departamento.nombre ?? "")}`)); break; }
      if (k === 6) throw new Error("Georef no respondió; probá más tarde");
      await esperar(k * 10_000);
    }
  }
  // En la Capital las comunas no importan: es una sola ciudad
  return salida.map((d) => (d.startsWith("ciudad autonoma") ? "caba" : d));
}

// --- Numeración de OpenStreetMap, por celdas de 0,1° ---

const celdas = new Map();
const celda = (lat, lon) => `${Math.floor(lat * 10)},${Math.floor(lon * 10)}`;
const sumar = (e, lat, lon) => { const k = celda(lat, lon); if (!celdas.has(k)) celdas.set(k, []); celdas.get(k).push(e); };
async function leer(archivo, agregar) {
  if (!existsSync(`${OSM}/${archivo}`)) throw new Error(`Falta datos/osm/${archivo}: correr scripts/extraer-numeracion-osm.sh`);
  for await (const l of createInterface({ input: createReadStream(`${OSM}/${archivo}`) })) {
    const x = JSON.parse(l.replace(/^\x1e/, "") || "null");
    if (x?.geometry) agregar(x.properties, x.geometry.coordinates);
  }
}
await leer("puntos.jsonl", (tags, [lon, lat]) => sumar({ type: "node", tags, lat, lon }, lat, lon));
await leer("edificios.jsonl", (tags, [lon, lat]) => sumar({ type: "edificio", tags, lat, lon }, lat, lon));
await leer("lineas.jsonl", (tags, c) => sumar({ type: "way", tags, geometry: c.map(([lon, lat]) => ({ lon, lat })) }, c[0][1], c[0][0]));
const alrededor = ({ lat, lon }) => [-1, 0, 1].flatMap((i) => [-2, -1, 0, 1, 2].flatMap((j) => celdas.get(celda(lat + i / 10, lon + j / 10)) ?? []));

// --- Proveedores, por localidad ---

const proveedores = JSON.parse(psql(`SELECT coalesce(json_agg(row_to_json(t)), '[]') FROM (
  SELECT p.cuit, d.domicilio_orig, d.calle, d.altura, d.localidad, d.departamento, d.provincia, d.precision, d.fuente_geo,
         ST_X(d.geom) AS lon, ST_Y(d.geom) AS lat
  FROM proveedores.proveedor p JOIN proveedores.domicilio d ON d.proveedor_id = p.id
  WHERE d.provincia <> 'Chubut' AND d.provincia <> 'Sin dato' AND p.cuit IS NOT NULL AND d.precision <> 'provincia' ORDER BY p.cuit) t`));
// "Buenos Aires" o "Río Negro" como localidad no dice dónde; en la Capital, Córdoba o Santa Fe sí es la ciudad
const SIN_LOCALIDAD = ["buenos aires", "rio negro", "tierra del fuego", "la pampa", "entre rios", "santa cruz", "chaco", "misiones"];
const APROXIMADAS = ["calle_altura_interpolada", "calle_altura_sin_validar", "calle_sin_altura", "barrio", "localidad"];
const declarada = (p) => (p.domicilio_orig ? callesDe(p.domicilio_orig).join(" y ") : (p.calle ?? ""));
const numero = (p) => entero(String(p.altura ?? "").trim());
const util = (p) => numero(p) && /[a-z]{3}|\d/i.test(declarada(p)) && (!p.domicilio_orig || new RegExp(`\\b0*${numero(p)}\\b`).test(p.domicilio_orig));
const mediana = (l) => l.sort((a, b) => a - b)[Math.floor(l.length / 2)];

const grupos = [...Map.groupBy(proveedores.filter((p) => p.localidad && !SIN_LOCALIDAD.includes(sinAcentos(p.localidad))), (p) => `${sinAcentos(p.localidad)}|${p.provincia}`)]
  .map(([k, l]) => ({ k, todos: l, pendientes: l.filter((p) => APROXIMADAS.includes(p.precision) && util(p)) }))
  .filter((g) => g.pendientes.length);

// Los puntos posibles del domicilio: exactos, o calculados entre dos números. Elegir entre ellos queda para después,
// cuando se sabe en qué partido cae cada uno
function posibles(p, tramos, sueltos, centro) {
  const n = numero(p), pedida = declarada(p);
  const nombresTodos = [...new Set([...tramos.map((t) => t.calle), ...sueltos.map((s) => s.calle)])].filter((c) => compatibles(pedida, c));
  let nombres = nombresTodos.filter((c) => mismoConjunto(c, pedida));
  if (!nombres.length && !PROVINCIAS.includes(sinAcentos(pedida))) nombres = nombresTodos.filter((c) => calleEquivalente(pedida, c));
  if (!nombres.length) return { motivo: "calle sin numeración" };
  const dentro = (x) => distanciaKm(x, centro) <= KM;

  const par = n % 2 ? "odd" : "even";
  const rango = tramos.filter((t) => nombres.includes(t.calle) && n >= t.desde && n <= t.hasta && t.hasta - t.desde <= 250);
  const vereda = rango.filter((t) => t.vereda === par || t.vereda === "all");
  const puertas = sueltos.filter((s) => nombres.includes(s.calle) && s.n === n);
  const exactos = [...puertas, ...(vereda.length ? vereda : rango).map((t) => ({ ...enTramo(t, n), calle: t.calle }))].filter(dentro);
  if (exactos.length) return { puntos: exactos };
  // Entre dos números conocidos de la misma calle
  const entre = nombres.map((c) => {
    const lista = [...tramos.filter((t) => t.calle === c), ...sueltos.filter((s) => s.calle === c).map((s) => ({ desde: s.n, hasta: s.n, linea: [s] }))];
    const x = lista.length ? enSalto(lista, n) : null;
    return x && { ...x, calle: c };
  }).filter((x) => x && dentro(x));
  return entre.length ? { puntos: entre, estimado: true } : { motivo: "altura sin numeración cercana" };
}

const corregidos = [], control = [], controlEstimado = [], motivos = new Map();
console.log(`${grupos.reduce((s, g) => s + g.pendientes.length, 0)} proveedores en ${grupos.length} localidades`);
const casos = [];
for (const g of grupos) {
  const centro = { lon: mediana(g.todos.map((p) => p.lon)), lat: mediana(g.todos.map((p) => p.lat)) };
  const testigos = g.todos.filter((p) => p.precision === "calle_altura" && p.fuente_geo.startsWith("georef") && util(p)).slice(0, CONTROL);
  const elementos = alrededor(centro);
  const tramos = leerCuadras(elementos);
  const sueltos = elementos.filter((e) => e.type !== "way" && entero(e.tags["addr:housenumber"])).map((e) => ({ calle: e.tags["addr:street"], n: entero(e.tags["addr:housenumber"]), lon: e.lon, lat: e.lat }));
  for (const [p, testigo] of [...testigos.map((p) => [p, true]), ...g.pendientes.map((p) => [p, false])]) casos.push({ p, testigo, centro, ...posibles(p, tramos, sueltos, centro) });
}
// Partido del proveedor: el de su localidad (el punto actual no sirve, puede estar mal)
const conPuntos = casos.filter((c) => c.puntos);
const todos = conPuntos.flatMap((c) => [c.centro, c.p, ...c.puntos]);
const deps = await departamentos(todos);
let k = 0;
for (const c of conPuntos) {
  const delCentro = deps[k++], actual = deps[k++];
  const declarado = c.p.provincia.startsWith("Ciudad Aut") ? "caba" : c.p.departamento ? `${sinAcentos(c.p.provincia)}|${sinAcentos(c.p.departamento)}` : delCentro;
  c.fuera = actual !== declarado && actual !== delCentro; // hoy está en otro partido: seguro que está mal
  c.puntos = c.puntos.filter(() => { const d = deps[k++]; return d === declarado || d === delCentro; });
}
// Lo que pasa el filtro pero no es firme. Se decide con el control: las localidades donde falla más de una vez
// (Neuquén, Rosario, Santa Fe) repiten calles, y lo calculado entre dos números suelto no resultó confiable
const fallas = new Map();
const dudoso = ({ p, centro, fuera }, punto, estimado) => {
  if (estimado) return "calculado entre dos números (no pasó el control)";
  if ((fallas.get(`${sinAcentos(p.localidad)}|${p.provincia}`) ?? 0) > 1) return "localidad donde falla el control";
  const km = distanciaKm(p, punto), capital = p.provincia.startsWith("Ciudad Aut");
  if (!mismoConjunto(declarada(p), punto.calle) && km > 0.5 && !capital) return "nombre parecido y lejos";
  // Si ya estaba sobre la calle, un salto grande es otra calle con el mismo nombre
  if (p.precision === "calle_sin_altura" && km > 1 && !capital && !fuera) return "otra calle con el mismo nombre";
  return null;
};
casos.sort((a, b) => b.testigo - a.testigo); // primero el control
for (const caso of casos) {
  const { p, testigo, puntos, estimado, motivo } = caso;
  const repetido = puntos?.some((a) => puntos.some((b) => distanciaKm(a, b) > KM_AMBIGUO));
  const falla = motivo ?? (!puntos.length ? "está en otro partido" : repetido ? "calle y altura repetidas" : null);
  const punto = falla ? null : puntos[0];
  if (testigo) {
    if (!punto) continue;
    const m = distanciaKm(p, punto) * 1000, k = `${sinAcentos(p.localidad)}|${p.provincia}`;
    (estimado ? controlEstimado : control).push({ m, p, calle: punto.calle });
    if (m > 500 && !caso.fuera) fallas.set(k, (fallas.get(k) ?? 0) + 1);
    continue;
  }
  if (!punto) { motivos.set(falla, (motivos.get(falla) ?? 0) + 1); continue; }
  const duda = dudoso(caso, punto, estimado);
  if (duda) { motivos.set(duda, (motivos.get(duda) ?? 0) + 1); continue; }
  corregidos.push({
    cuit: p.cuit, domicilio_orig: p.domicilio_orig ?? "", calle: p.calle ?? punto.calle, altura: p.altura, localidad: p.localidad, departamento: p.departamento, provincia: p.provincia,
    ...(estimado ? { precision: "calle_altura_interpolada", fuente_geo: "osm/cuadras-vecinas" } : { precision: "calle_altura", fuente_geo: "osm/cuadras" }),
    lon: punto.lon, lat: punto.lat, antes: p.precision, calle_osm: punto.calle, metros: Math.round(distanciaKm(p, punto) * 1000),
  });
}

const firme = (x) => (fallas.get(`${sinAcentos(x.p.localidad)}|${x.p.provincia}`) ?? 0) <= 1;
const resumen = (l) => {
  const d = l.map((x) => x.m).sort((a, b) => a - b);
  return d.length ? `${d.length} · mediana ${Math.round(d[Math.floor(d.length / 2)])} m · a menos de 100 m: ${d.filter((x) => x <= 100).length} · a más de 1 km: ${d.filter((x) => x > 1000).length}` : "0";
};
console.log(`\nControl con proveedores que ya ubicaba Georef:\n  exactos: ${resumen(control)}\n  sin las localidades que fallan: ${resumen(control.filter(firme))}\n  entre dos números: ${resumen(controlEstimado)}`);
for (const x of [...control, ...controlEstimado].filter((x) => x.m > 100)) console.log(`     ${Math.round(x.m)} m · ${x.p.domicilio_orig}, ${x.p.localidad} → ${x.calle}`);
console.log(`\nSe pueden ubicar: ${corregidos.length}`, Object.fromEntries([...Map.groupBy(corregidos, (c) => `${c.antes} → ${c.precision}`)].map(([k, v]) => [k, v.length])));
console.log("No:", Object.fromEntries(motivos));
const archivo = `${SALIDA}/correcciones-cuadras-provincias-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(archivo, JSON.stringify(corregidos, null, 1));
console.log(`Detalle: ${archivo}`);

if (!APLICAR) {
  console.log("\nNo se tocó la base. Para guardar las correcciones: --aplicar");
  process.exit(0);
}

const json = JSON.stringify(corregidos);
if (json.includes("$correcciones$")) throw new Error("Texto inesperado en los datos");
psql(`BEGIN;
  CREATE TEMP TABLE nuevas ON COMMIT DROP AS SELECT * FROM json_to_recordset($correcciones$${json}$correcciones$) AS t(
    cuit text, domicilio_orig text, calle text, altura text, localidad text, departamento text,
    provincia text, precision text, fuente_geo text, lon float8, lat float8);
  INSERT INTO proveedores.domicilio_correccion
    (cuit, domicilio_orig, calle, altura, localidad, departamento, provincia, precision, fuente_geo, geom, actualizado_en)
  SELECT cuit, domicilio_orig, calle, altura, localidad, departamento, provincia, precision, fuente_geo,
         ST_SetSRID(ST_MakePoint(lon, lat), 4326), now() FROM nuevas
  ON CONFLICT (cuit) DO UPDATE SET
    domicilio_orig = EXCLUDED.domicilio_orig, calle = EXCLUDED.calle, altura = EXCLUDED.altura,
    localidad = EXCLUDED.localidad, departamento = EXCLUDED.departamento, provincia = EXCLUDED.provincia,
    precision = EXCLUDED.precision, fuente_geo = EXCLUDED.fuente_geo, geom = EXCLUDED.geom, actualizado_en = now()
  WHERE domicilio_correccion.precision <> 'manual';
  UPDATE proveedores.domicilio d
  SET precision = c.precision, fuente_geo = c.fuente_geo, geom = c.geom
  FROM nuevas n JOIN proveedores.domicilio_correccion c ON c.cuit = n.cuit JOIN proveedores.proveedor p ON p.cuit = c.cuit
  WHERE d.proveedor_id = p.id AND coalesce(d.domicilio_orig, '') = c.domicilio_orig AND d.precision <> 'manual';
  COMMIT;`);
console.log(`\n${corregidos.length} correcciones guardadas en proveedores.domicilio_correccion y aplicadas.`);
