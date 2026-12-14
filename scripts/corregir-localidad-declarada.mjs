#!/usr/bin/env node
// Corrige proveedores de otras provincias ubicados en una localidad que no es la de su domicilio:
//
//  1. El domicilio nombra una localidad ("SARMIENTO Nro 709 LOCALIDAD DE LEONES") y el punto está lejos de ella
//     (el padrón decía "Córdoba"): se busca la calle y la altura en la localidad nombrada.
//  2. El padrón dice solo "Buenos Aires" o la provincia (calle_altura_sin_validar): el punto estaba en la primera
//     calle con ese nombre de toda la provincia. Si el domicilio no nombra la localidad y la dirección existe en
//     más de un lugar, no se puede saber: pasa al centro de la provincia, con precisión "provincia".
//
// Uso (con el stack levantado, desde la raíz del repo):
//   node scripts/corregir-localidad-declarada.mjs             # muestra qué cambiaría; no toca la base
//   node scripts/corregir-localidad-declarada.mjs --aplicar   # además guarda las correcciones
//
// Usa Georef (localidades y direcciones) y, si no conoce la calle, Nominatim (una consulta por segundo). Las
// respuestas quedan en datos/geocodificacion/cache-localidad-declarada.json.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { calleEquivalente, distanciaKm, sinAcentos } from "./lib/calles.mjs";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const SALIDA = `${RAIZ}datos/geocodificacion`;
const CACHE = `${SALIDA}/cache-localidad-declarada.json`;
const GEOREF = "https://apis.datos.gob.ar/georef/api";
const AGENTE = "nodo-ide-economia-chubut/1.0 (+https://github.com/SergioArias76/nodo-ide-economia)";
const KM_LOCALIDAD = 12; // una dirección es de la localidad nombrada si está a menos de esto de su centro
const KM_LEJOS = 12; // el punto actual contradice a la localidad nombrada si está más lejos
const KM_MISMO_LUGAR = 0.6; // resultados más cerca que esto son el mismo lugar

const APLICAR = process.argv.includes("--aplicar");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(SALIDA, { recursive: true });
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};

function psql(sql) {
  const r = spawnSync("docker", ["compose", "exec", "-T", "postgis", "psql", "-U", "ide_admin", "-d", "ide", "-v", "ON_ERROR_STOP=1", "-At"], {
    cwd: RAIZ, input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout;
}

async function pedir(url, pausa) {
  if (cache[url]) return cache[url];
  for (let i = 1; i <= 6; i++) {
    await esperar(pausa);
    const r = await fetch(url, { headers: { "User-Agent": AGENTE }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (r?.ok) return (cache[url] = await r.json());
    if (r && r.status >= 400 && r.status < 500 && r.status !== 429) return null; // el domicilio no se entiende
    await esperar(i * 10_000); // cupo agotado o servicio caído
  }
  throw new Error(`Sin respuesta de ${new URL(url).host}; volvé a correrlo más tarde (retoma desde la caché)`);
}
const georef = async (recurso, params) => (await pedir(`${GEOREF}/${recurso}?${new URLSearchParams(params)}`, 150))?.[recurso] ?? [];

// --- Localidad nombrada en el domicilio, después de la altura ---

const PROVINCIAS = "buenos aires|bs\\.? ?as\\.?|catamarca|chaco|chubut|cordoba|corrientes|entre rios|formosa|jujuy|la pampa|la rioja|mendoza|misiones|neuquen|rio negro|salta|san juan|san luis|santa cruz|santa fe|santiago del estero|tierra del fuego|tucuman";
const ABREVIADAS = { "gral san martin": "san martin", "ramos megia": "ramos mejia", "saez pena": "saenz pena", totuguitas: "tortuguitas", "manuel b. gonnet": "manuel b gonnet", "lanus este": "lanus", "saavedra- pigue": "pigue", "necochea - quequen": "quequen", "gral. san martin": "san martin", "guillermo hudson": "guillermo enrique hudson" };
function localidadNombrada(domicilio) {
  let t = sinAcentos(domicilio ?? "").replace(/\s+/g, " ").replace(/\b(piso|dpto|depto|of|oficina|local|entre|pb|casa|torre|esquina|esq|planta)\b.*$/, "");
  t = /\d+\s+(?:-\s*)?([a-z][a-z .:\-]{3,})$/.exec(t)?.[1] ?? "";
  if (/^b[º°ª. ]|^barrio/.test(t)) return null; // un barrio, no una localidad
  t = t.replace(/^(localidad:?|loc|distrito|departamento|partido|ciudad)\.?\s+(de\s+)?/, "").replace(/\bprr?ov(incia)?\b\.?.*$/, "");
  t = t.replace(new RegExp(`(?<=\\w)\\s*-?\\s*\\b(${PROVINCIAS})$`), "").replace(/^[\s.-]+|[\s.-]+$/g, "");
  t = ABREVIADAS[t] ?? t;
  if (t.length < 4 || new RegExp(`^(${PROVINCIAS}|norte|sur|este|oeste|parque industrial|recoleta|palermo|almagro|nunez)$`).test(t)) return null;
  return t;
}
const esCaba = (d) => /\b(caba|c\.a\.b\.a|capital federal|cap\.? fed|ciudad autonoma|ciud\.? ?aut)/.test(sinAcentos(d ?? ""));

// Lugares con ese nombre exacto en la provincia. Los repetidos por categoría quedan como uno solo
// En la provincia de Buenos Aires, "San Martín" y "San Andrés" son del partido de General San Martín; Georef
// tiene con esos nombres parajes de Magdalena y Bolívar
const SITIOS = {
  "Buenos Aires": {
    "san martin": [{ nombre: "General San Martín", departamento: "General San Martín", lon: -58.5367, lat: -34.5747 }],
    "san andres": [{ nombre: "San Andrés", departamento: "General San Martín", lon: -58.5409, lat: -34.5619 }],
  },
};
async function lugares(nombre, provincia) {
  if (SITIOS[provincia]?.[nombre]) return SITIOS[provincia][nombre];
  const l = await georef("asentamientos", { nombre, provincia, max: "30", campos: "nombre,departamento.nombre,localidad_censal.nombre,centroide" });
  const exacto = (s) => sinAcentos(s ?? "").replace(/[^a-z0-9 ]/g, "") === nombre.replace(/[^a-z0-9 ]/g, "");
  const unicos = [];
  for (const x of l.filter((x) => exacto(x.nombre) || exacto(x.localidad_censal?.nombre))) {
    const c = { lon: x.centroide.lon, lat: x.centroide.lat, nombre: x.nombre, departamento: x.departamento?.nombre };
    if (!unicos.some((u) => distanciaKm(u, c) < KM_LOCALIDAD)) unicos.push(c);
  }
  return unicos;
}

const alturaDe = (p) => (/^\d{1,5}$/.test(p.altura ?? "") && Number(p.altura) > 0 ? p.altura : null);
const calleDe = (p) => (p.calle ?? "").replace("Avenida.", "Avenida").trim();

// Todos los lugares de la provincia donde existen esa calle y esa altura
async function direcciones(p, provincia) {
  const l = await georef("direcciones", { direccion: `${calleDe(p)} ${alturaDe(p)}`, provincia, max: "300" });
  return l.filter((x) => x.ubicacion?.lat && x.altura?.valor && calleEquivalente(calleDe(p), x.calle.nombre))
    .map((x) => ({ lon: x.ubicacion.lon, lat: x.ubicacion.lat, calle: x.calle.nombre, localidad: x.localidad_censal?.nombre, departamento: x.departamento?.nombre, provincia: x.provincia.nombre }));
}
const agrupar = (l) => l.reduce((g, x) => (g.some((y) => distanciaKm(x, y) < KM_MISMO_LUGAR) ? g : [...g, x]), []);

async function enLocalidad(p, nombre, provincia) {
  const sitios = await lugares(nombre, provincia);
  if (!sitios.length) return { motivo: "no es una localidad conocida" };
  const base = { provincia: p.provincia === "Sin dato" ? provincia : p.provincia };
  if (alturaDe(p)) {
    const cerca = agrupar((await direcciones(p, provincia)).filter((x) => sitios.some((s) => distanciaKm(s, x) < KM_LOCALIDAD)));
    // Entre varias cercanas, la que Georef pone en la localidad nombrada
    const propias = cerca.filter((x) => sinAcentos(x.localidad ?? "") === nombre);
    const elegida = cerca.length === 1 ? cerca[0] : propias.length === 1 ? propias[0] : null;
    if (elegida) return { ...base, ...elegida, localidad: sitios.find((s) => distanciaKm(s, elegida) < KM_LOCALIDAD).nombre, precision: "calle_altura", fuente_geo: "georef/localidad-declarada" };
    if (!cerca.length || cerca.length > 1) {
      const q = new URLSearchParams({ street: `${alturaDe(p)} ${calleDe(p)}`, city: nombre, state: provincia, country: "Argentina", format: "jsonv2", addressdetails: "1", limit: "3" });
      const r = ((await pedir(`https://nominatim.openstreetmap.org/search?${q}`, 1100)) ?? [])
        .map((x) => ({ lon: Number(x.lon), lat: Number(x.lat), calle: x.address?.road ?? "", numero: x.address?.house_number }))
        .filter((x) => calleEquivalente(calleDe(p), x.calle) && sitios.some((s) => distanciaKm(s, x) < KM_LOCALIDAD));
      const con = agrupar(r.filter((x) => x.numero)), sin = agrupar(r);
      const x = con.length === 1 ? con[0] : !con.length && sin.length === 1 ? sin[0] : null;
      if (x) {
        const s = sitios.find((s) => distanciaKm(s, x) < KM_LOCALIDAD);
        return { ...base, lon: x.lon, lat: x.lat, calle: x.calle, localidad: s.nombre, departamento: s.departamento, precision: x.numero ? "calle_altura" : "calle_sin_altura", fuente_geo: "nominatim/localidad-declarada" };
      }
    }
  }
  if (sitios.length > 1) return { motivo: "localidad repetida en la provincia" };
  return { ...base, lon: sitios[0].lon, lat: sitios[0].lat, calle: p.calle, localidad: sitios[0].nombre, departamento: sitios[0].departamento, precision: "localidad", fuente_geo: "georef/localidad-declarada" };
}

// --- Proveedores ---

const proveedores = JSON.parse(psql(`SELECT coalesce(json_agg(row_to_json(t)), '[]') FROM (
  SELECT p.cuit, p.tipo_persona, d.domicilio_orig, d.calle, d.altura, d.cp, d.localidad, d.departamento, d.provincia, d.precision, d.fuente_geo,
         ST_X(d.geom) AS lon, ST_Y(d.geom) AS lat
  FROM proveedores.proveedor p JOIN proveedores.domicilio d ON d.proveedor_id = p.id
  WHERE d.provincia IS DISTINCT FROM 'Chubut' AND p.cuit IS NOT NULL AND d.precision NOT IN ('manual', 'proveedor') ORDER BY p.cuit) t`));
const centros = Object.fromEntries((await georef("provincias", { max: "24", campos: "nombre,centroide" })).map((x) => [x.nombre, { lon: x.centroide.lon, lat: x.centroide.lat }]));
const CABA = "Ciudad Autónoma de Buenos Aires";
const provinciaDe = (p) => {
  const directa = Object.keys(centros).find((c) => sinAcentos(c) === sinAcentos(p.provincia) || (c.startsWith("Tierra del Fuego") && p.provincia.startsWith("Tierra del Fuego")));
  return directa ?? null;
};

const corregidos = [];
const sinCambio = new Map();
const contar = (m) => sinCambio.set(m, (sinCambio.get(m) ?? 0) + 1);
const guardar = (p, r, caso) => corregidos.push({
  cuit: p.cuit, domicilio_orig: p.domicilio_orig ?? "", calle: p.calle, altura: p.altura, localidad: r.localidad ?? p.localidad,
  departamento: r.departamento ?? p.departamento, provincia: r.provincia ?? p.provincia, precision: r.precision, fuente_geo: r.fuente_geo, lon: r.lon, lat: r.lat,
  caso, antes: p.precision, localidad_antes: p.localidad, km: Math.round(distanciaKm(p, r) * 10) / 10,
});

for (const [i, p] of proveedores.entries()) {
  if (i % 200 === 0) { console.log(`  ${i}/${proveedores.length}`); writeFileSync(CACHE, JSON.stringify(cache)); }
  const provincia = provinciaDe(p), vago = p.precision === "calle_altura_sin_validar";
  const nombrada = localidadNombrada(p.domicilio_orig);
  if (nombrada && provincia && provincia !== CABA && nombrada !== sinAcentos(p.localidad ?? "")) {
    const sitios = await lugares(nombrada, provincia);
    // Solo si el punto actual contradice al domicilio: "Palermo" dentro de la Capital o un barrio no cuentan
    if (sitios.length && (vago || sitios.every((s) => distanciaKm(s, p) > KM_LEJOS))) {
      const r = await enLocalidad(p, nombrada, provincia);
      // A un punto exacto cercano solo lo reemplaza otro exacto: puede ser una localidad homónima de un partido
      // vecino ("Remedios de Escalada" hay en Lanús y en Tres de Febrero)
      if (p.precision === "calle_altura" && r.precision !== "calle_altura" && distanciaKm(p, r) < 35) { contar("posible homónima cercana"); continue; }
      if (r.precision) { guardar(p, r, "localidad nombrada"); continue; }
      if (!vago) { contar(r.motivo); continue; }
    }
  }
  if (!vago) continue;
  if (!provincia) { contar("sin provincia"); continue; }
  // El padrón sí dice el partido o la localidad (Avellaneda, La Matanza): no es una dirección sin lugar
  const generica = sinAcentos(p.localidad ?? "");
  if (generica && generica !== sinAcentos(p.provincia) && generica !== sinAcentos(provincia)) { contar("con partido o localidad en el padrón"); continue; }
  if (provincia.startsWith("Tierra del Fuego")) { contar("Tierra del Fuego (el centro de la provincia cae en la Antártida)"); continue; }
  // La dirección, en toda la provincia (y en la Capital, si el padrón dice "Buenos Aires")
  const donde = provincia === "Buenos Aires" ? [provincia, CABA] : [provincia];
  const enCaba = esCaba(p.domicilio_orig);
  const todas = alturaDe(p) ? agrupar((await Promise.all((enCaba ? [CABA] : donde).map((q) => direcciones(p, q)))).flat()) : [];
  if (todas.length === 1) {
    const x = todas[0];
    if (enCaba) { guardar(p, { ...x, localidad: CABA, precision: "calle_altura", fuente_geo: "georef/localidad-declarada" }, "dice Capital"); continue; }
    // Un solo lugar posible entre los que conoce Georef: probable, no seguro. Sigue como "sin validar"
    if (distanciaKm(x, p) > KM_MISMO_LUGAR) guardar(p, { ...x, localidad: x.provincia === CABA ? CABA : x.localidad, precision: "calle_altura_sin_validar", fuente_geo: "georef/unica" }, "único lugar posible");
    else contar("ya está en el único lugar posible");
    continue;
  }
  guardar(p, { ...centros[provincia], localidad: p.localidad, precision: "provincia", fuente_geo: "georef/localidad-desconocida" }, todas.length ? `posible en varios lugares` : "dirección que no aparece");
}
writeFileSync(CACHE, JSON.stringify(cache));

console.log(`\n${corregidos.length} a corregir de ${proveedores.length}:`);
for (const [caso, l] of Map.groupBy(corregidos, (c) => c.caso)) {
  console.log(`  ${caso}: ${l.length}`, Object.fromEntries([...Map.groupBy(l, (c) => `${c.antes} → ${c.precision}`)].map(([k, v]) => [k, v.length])));
}
console.log("Sin cambio:", Object.fromEntries(sinCambio));
const archivo = `${SALIDA}/correcciones-localidad-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(archivo, JSON.stringify(corregidos, null, 1));
console.log(`Detalle: ${archivo}`);

if (!APLICAR) {
  console.log("\nNo se tocó la base. Para guardar las correcciones: --aplicar");
  process.exit(0);
}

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
  SET calle = c.calle, altura = c.altura, localidad = c.localidad, departamento = c.departamento, provincia = c.provincia,
      precision = c.precision, fuente_geo = c.fuente_geo, geom = c.geom
  FROM proveedores.domicilio_correccion c JOIN proveedores.proveedor p ON p.cuit = c.cuit
  WHERE d.proveedor_id = p.id AND coalesce(d.domicilio_orig, '') = c.domicilio_orig
    AND c.fuente_geo IN ('georef/localidad-declarada', 'nominatim/localidad-declarada', 'georef/unica', 'georef/localidad-desconocida');
  COMMIT;`);
console.log(`\n${corregidos.length} correcciones guardadas en proveedores.domicilio_correccion y aplicadas.`);
