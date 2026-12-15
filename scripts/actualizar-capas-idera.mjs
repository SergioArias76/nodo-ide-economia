#!/usr/bin/env node
// Genera portal/src/lib/capas-idera.json a partir del catálogo de capas del visor de IDERA
// (mapa.idera.gob.ar): servicios WMS nacionales agrupados por tema (educación, salud, transporte…).
// Uso: node scripts/actualizar-capas-idera.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ORIGEN = "https://mapa.idera.gob.ar/src/config/data.json";
const DESTINO = fileURLToPath(new URL("../portal/src/lib/capas-idera.json", import.meta.url));

// Servicios sin datos del Chubut (catastro de la provincia de Buenos Aires)
const EXCLUIDOS = ["geo.arba.gov.ar"];
// Capas que IDERA publica sin título propio
const TITULOS = { "areas_protegidas:eco-regiones_Arg": "Ecorregión" };

const slug = (s) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const datos = await (await fetch(ORIGEN)).json();

const grupos = new Map(); // sección de IDERA → nombre del grupo (la primera aparición manda)
const capas = [];
const ids = new Set();

for (const item of datos.items) {
  // Solo los "Datos" temáticos: WMS con capas elegidas. Se omiten mapas base y la pestaña "Organismos".
  if (item.type !== "wms" || !item.allowed_layers) continue;
  const url = item.host.split("?")[0];
  if (!url.startsWith("https://")) continue; // un sitio https no puede cargar servicios http
  if (EXCLUIDOS.some((h) => url.includes(h))) continue;
  if (!grupos.has(item.seccion)) grupos.set(item.seccion, item.nombre);

  for (const nombre of item.allowed_layers) {
    const extra = item.customize_layers?.[nombre] ?? {};
    const titulo = (extra.new_title ?? TITULOS[nombre] ?? nombre).trim();
    let id = slug(titulo);
    while (ids.has(id)) id += "-2";
    ids.add(id);
    capas.push({
      id,
      grupo: grupos.get(item.seccion),
      titulo,
      resumen: (extra.new_abstract ?? "").trim(),
      url,
      capa: nombre,
      // Solo se consulta con clic lo que el servicio devuelve en JSON
      consultable: item.feature_info_format === "application/json",
    });
  }
}

// Capas del IGN que el visor de IDERA no ofrece y que sirven para ubicar la demanda del Estado
// (establecimientos públicos). Van al final de su grupo.
const IGN = "https://wms.ign.gob.ar/geoserver/wms";
const ADICIONALES = [
  {
    id: "edificio-gubernamental",
    grupo: "Geografía social",
    titulo: "Edificio gubernamental",
    resumen: "Construcción destinada al asiento de la autoridad oficial de un organismo nacional, provincial, municipal o comunal, y sede de actividades públicas administrativas.",
    capa: "ign:puntos_de_asentamientos_y_edificios_020101",
  },
  {
    id: "edificio-de-cultura",
    grupo: "Geografía social",
    titulo: "Edificio de cultura",
    resumen: "Construcción destinada a la manifestación de expresiones culturales y artísticas (museos, bibliotecas, teatros, centros culturales). Datos del SInCA.",
    capa: "ign:cultura_y_religion_AL021",
  },
  {
    id: "instalacion-deportiva-y-de-esparcimiento",
    grupo: "Geografía social",
    titulo: "Instalación deportiva y de esparcimiento",
    resumen: "Instalación destinada a la práctica de deportes y al esparcimiento.",
    capa: "ign:puntos_de_recreacion_AK040",
  },
  {
    id: "institucion-penitenciaria",
    grupo: "Defensa y Seguridad",
    titulo: "Institución penitenciaria",
    resumen: "Conjunto de instalaciones destinadas al cumplimiento de las penas previstas en las sentencias judiciales.",
    capa: "ign:estructuras_operativas_y_defensivas_090101",
  },
  // Pedidas por el área. Aeropuerto, aeródromo y central eléctrica ya están en IDERA desde Transporte y
  // Energía, pero sin WFS (no se analizan ni se copian al nodo): la del IGN va al lado.
  {
    id: "aeropuerto-ign",
    grupo: "Transporte",
    titulo: "Aeropuerto (IGN)",
    resumen: "Estación terrestre provista de un conjunto de pistas, instalaciones y servicios destinados al tráfico regular de aeronaves. Puede tener aduana.",
    capa: "ign:puntos_de_transporte_aereo_GB005",
  },
  {
    id: "aerodromo-ign",
    grupo: "Transporte",
    titulo: "Aeródromo (IGN)",
    resumen: "Lugar de aterrizaje de aeronaves de menor porte que un aeropuerto, con o sin instalaciones de servicios y sin aduana. Incluye aeroclub.",
    capa: "ign:puntos_de_transporte_aereo_GB001",
  },
  {
    id: "central-electrica-ign",
    grupo: "Industria y Servicios",
    titulo: "Central eléctrica (IGN)",
    resumen: "Edificio y equipamiento necesario para la generación de energía eléctrica.",
    capa: "ign:puntos_de_energia_AD010",
  },
  {
    id: "antena",
    grupo: "Industria y Servicios",
    titulo: "Antena",
    resumen: "Dispositivo diseñado con el objetivo de emitir o recibir ondas electromagnéticas. Está ubicado sobre el suelo.",
    capa: "ign:puntos_de_comunicacion_AT010",
  },
  {
    id: "edificio-de-comunicaciones",
    grupo: "Industria y Servicios",
    titulo: "Edificio de comunicaciones",
    resumen: "Edificio público destinado a la transmisión y recepción de mensajes realizados por distintas tecnologías y medios.",
    capa: "ign:puntos_de_asentamientos_y_edificios_020102",
  },
  {
    id: "afloramiento-rocoso",
    grupo: "Geografía física",
    titulo: "Afloramiento rocoso",
    resumen: "Manifestación en superficie de alguna litología de cualquier tipo y composición. Incluye macizo rocoso.",
    capa: "ign:edafologia_afloramiento_rocoso",
  },
];
for (const a of ADICIONALES) {
  if (ids.has(a.id)) continue; // IDERA ya la ofrece
  ids.add(a.id);
  const ultima = capas.findLastIndex((c) => c.grupo === a.grupo);
  capas.splice(ultima + 1, 0, { ...a, url: IGN, consultable: true });
}

// ¿El servicio permite usar sus imágenes desde otro sitio (CORS)? Sin eso, la captura PNG/PDF
// falla si la capa está visible; con eso se la pide con crossOrigin. Un servicio caído cuenta como "no".
const cors = {};
for (const url of new Set(capas.map((c) => c.url))) {
  try {
    const r = await fetch(`${url}?service=WMS&request=GetCapabilities&version=1.3.0`, {
      headers: { Origin: "https://ide.chubut.example" },
      signal: AbortSignal.timeout(20000),
    });
    cors[url] = r.ok && r.headers.has("access-control-allow-origin");
  } catch {
    cors[url] = false;
  }
  console.log(`${cors[url] ? "CORS   " : "sin CORS"} ${url}`);
}
for (const c of capas) c.cors = cors[c.url];

// ¿La capa se puede descargar por WFS en GeoJSON desde otro sitio? Es lo que necesita el análisis
// geográfico del visor (conteo, áreas de influencia, superposición…). Se prueba pidiendo un elemento.
async function tieneWfs(url, nombre) {
  const q = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    typeNames: nombre,
    count: "1",
    outputFormat: "application/json",
  });
  try {
    const r = await fetch(`${url}?${q}`, { headers: { Origin: "https://ide.chubut.example" }, signal: AbortSignal.timeout(60000) });
    return r.ok && r.headers.has("access-control-allow-origin") && Array.isArray((await r.json()).features);
  } catch {
    return false; // sin WFS o con respuesta que no es GeoJSON
  }
}

for (const c of capas) {
  c.wfs = false;
  if (!c.cors) continue;
  // IDERA cita algunas capas con un prefijo viejo ("ign:...") que el WFS ya no reconoce; en el punto de
  // acceso del workspace alcanza con el nombre sin prefijo
  const local = c.capa.split(":").pop();
  if (await tieneWfs(c.url, c.capa)) c.wfs = true;
  else if (local !== c.capa && (await tieneWfs(c.url, local))) {
    c.wfs = true;
    c.capaWfs = local;
  }
  console.log(`${c.wfs ? "WFS   " : "sin WFS"} ${c.titulo}${c.capaWfs ? ` (como ${c.capaWfs})` : ""}`);
}

writeFileSync(DESTINO, JSON.stringify({ origen: ORIGEN, generado: new Date().toISOString().slice(0, 10), capas }, null, 2) + "\n");
console.log(`${capas.length} capas en ${new Set(capas.map((c) => c.grupo)).size} grupos → ${DESTINO}`);
