#!/usr/bin/env node
// Copia al nodo los límites (polígonos) de los gobiernos locales del Chubut de la capa ign:municipio del IGN,
// con el código del INDEC (in1), en base.limite_gobierno_local.
//
// Por qué: la capa "Gobierno local" del catálogo de IDERA (nacional.gobierno_local) es de puntos, y para la
// población por gobierno local (postgis/etl/poblacion_censo2022.sql) hacen falta las áreas: superficie,
// densidad y proveedores adentro. Cambian poco: alcanza con correrlo cuando el IGN los actualice.
//
// Uso: node scripts/importar-limites-gobiernos-locales.mjs   (requiere el stack levantado y el .env de la raíz)
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const env = Object.fromEntries(
  readFileSync(`${RAIZ}.env`, "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => {
      const [k, ...v] = l.split("=");
      return [k, v.join("=").replace(/^["']|["']$/g, "")];
    }),
);

const WFS =
  "https://wms.ign.gob.ar/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=ign:municipio" +
  "&outputFormat=application/json&srsName=EPSG:4326&CQL_FILTER=" +
  encodeURIComponent("in1 LIKE '26%'");

const texto = (s) => (s == null ? "NULL" : `'${String(s).trim().replaceAll("'", "''")}'`);

function psql(sql) {
  const r = spawnSync("docker", ["compose", "exec", "-T", "postgis", "psql", "-v", "ON_ERROR_STOP=1", "-q", "-A", "-t", "-U", env.POSTGRES_USER, "-d", env.IDE_DB], {
    cwd: RAIZ,
    input: sql,
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
  if (r.status !== 0) throw new Error(r.stderr || "psql falló");
  return r.stdout;
}

const r = await fetch(WFS, { signal: AbortSignal.timeout(180_000) });
if (!r.ok) throw new Error(`IGN respondió ${r.status}`);
const { features } = await r.json();
const chubut = features.filter((f) => String(f.properties.in1).startsWith("26") && f.geometry);
if (chubut.length < 40) throw new Error(`El IGN devolvió solo ${chubut.length} gobiernos locales del Chubut: no se reemplaza lo que hay`);

const filas = chubut.map(
  (f) =>
    `(${texto(f.properties.in1)}, ${texto(f.properties.fna)}, ${texto(f.properties.gna)}, ` +
    `ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${texto(JSON.stringify(f.geometry))}), 4326)), 3)))`,
);

psql(`
BEGIN;
CREATE TABLE IF NOT EXISTS base.limite_gobierno_local (
  codigo  text PRIMARY KEY,   -- código INDEC (in1)
  nombre  text,
  tipo    text,
  geom    geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS limite_gobierno_local_geom ON base.limite_gobierno_local USING gist (geom);
TRUNCATE base.limite_gobierno_local;
INSERT INTO base.limite_gobierno_local (codigo, nombre, tipo, geom) VALUES
${filas.join(",\n")};
COMMIT;
`);
console.log(`${chubut.length} límites de gobiernos locales del Chubut cargados en base.limite_gobierno_local`);
