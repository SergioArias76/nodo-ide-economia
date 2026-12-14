#!/usr/bin/env node
// Corrige los estilos ya publicados de las capas nacionales que desaparecen en algunos zooms (ver lib/escalas.mjs).
// La importación (importar-capas-nacionales.mjs) ya lo hace con las capas nuevas.
//   node scripts/cerrar-huecos-estilos.mjs             # muestra qué capas tienen huecos
//   node scripts/cerrar-huecos-estilos.mjs --aplicar   # los corrige en GeoServer
import { readFileSync } from "node:fs";
import { cerrarHuecos } from "./lib/escalas.mjs";

const env = Object.fromEntries(readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]));
const DOMINIO = env.DOMINIO || env.DOMAIN || "localhost";
if (DOMINIO === "localhost") process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // certificado autofirmado de desarrollo
const REST = `https://${DOMINIO}/geoserver/rest/workspaces/nacional/styles`;
const cabeceras = { Authorization: `Basic ${Buffer.from(`${env.GEOSERVER_ADMIN_USER}:${env.GEOSERVER_ADMIN_PASSWORD}`).toString("base64")}` };

const r = await fetch(`${REST}.json`, { headers: cabeceras });
if (!r.ok) throw new Error(`GeoServer respondió ${r.status}`);
let n = 0;
for (const { name } of (await r.json()).styles.style) {
  const sld = await (await fetch(`${REST}/${name}.sld`, { headers: cabeceras })).text();
  const { sld: nuevo, huecos } = cerrarHuecos(sld);
  if (!huecos.length) continue;
  n++;
  let hecho = "";
  if (process.argv.includes("--aplicar")) {
    const p = await fetch(`${REST}/${name}`, { method: "PUT", headers: { ...cabeceras, "Content-Type": "application/vnd.ogc.sld+xml" }, body: nuevo });
    hecho = p.ok ? " ✓" : ` ✗ ${p.status}`;
  }
  console.log(`${name}: ${huecos.map(([a, b]) => `1:${a.toLocaleString("es-AR")} a 1:${b.toLocaleString("es-AR")}`).join(" · ")}${hecho}`);
}
console.log(`\n${n} estilos con huecos`);
