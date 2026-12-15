// Carga en GeoNetwork las fichas de metadatos (ISO 19139, perfil IDERA) de todas las capas del nodo, con
// sus enlaces OGC:WMS y OGC:WFS: proveedores, población y las copias de capas nacionales recortadas al
// Chubut (estas, desde el registro nacional.capas que deja importar-capas-nacionales.mjs). Cada ficha
// tiene un identificador fijo: correrlo de nuevo la actualiza (no la duplica) y queda pública.
//
// Cada ficha lleva lo que pide la IDE para una capa: organismo productor, fecha de actualización, escala o
// resolución, sistema de referencia, cobertura territorial, restricciones de uso, linaje y condiciones
// de acceso. Para cambiar un texto, se edita este archivo y se vuelve a correr (también después de copiar
// capas nacionales nuevas).
//
// Uso (con el stack levantado, desde la raíz del repo; contraseña de admin en .env):
//   node scripts/cargar-metadatos-geonetwork.mjs              # carga o actualiza todas
//   node scripts/cargar-metadatos-geonetwork.mjs --ver [id]   # solo imprime el XML de una ficha
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

function leerEnv() {
  const env = {};
  const archivo = `${RAIZ}.env`;
  if (!existsSync(archivo)) return env;
  for (const linea of readFileSync(archivo, "utf8").split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}
const ENV = { ...leerEnv(), ...process.env };
const DOMINIO = ENV.DOMINIO || "localhost";
const API = ENV.GEONETWORK_API || `https://${DOMINIO}/geonetwork/srv/api`;
const PUBLICO = `https://${DOMINIO}`;
// Certificado autofirmado solo en desarrollo
if (DOMINIO === "localhost") process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const HOY = new Date().toISOString().slice(0, 10);

// Responsable de los datos, con el contacto que publica el Registro de Proveedores
const RESPONSABLE = {
  area: "Área de Transparencia y Normatización de Contrataciones Públicas",
  organizacion:
    "Oficina Provincial de Contrataciones - Subsecretaría de Coordinación Financiera - Ministerio de Economía de la Provincia del Chubut",
  provincia: "Chubut",
  telefono: "+54 280 4485422",
  correo: "registrodeproveedores@chubut.gob.ar",
  horario: "Lunes a viernes de 8 a 14 h",
  pais: "Argentina",
};

const LICENCIA =
  "Datos abiertos publicados bajo la licencia Creative Commons Atribución 4.0 Internacional (CC BY 4.0): " +
  "se pueden copiar, redistribuir y transformar, también con fines comerciales, citando la fuente: " +
  "Nodo IDE Economía Chubut, Oficina Provincial de Contrataciones, Ministerio de Economía de la Provincia del Chubut.";

const LINAJE =
  "Proveedores inscriptos en el Registro Provincial de Proveedores del Estado: la base es el padrón del " +
  "Sistema Integrado de Administración Financiera y Control (SIAFyC) y los datos recientes de la plataforma " +
  "del Registro de Proveedores (https://proveedores.chubut.gob.ar), que tienen prioridad por CUIT. El " +
  "domicilio legal se geocodificó con el Servicio de Normalización de Datos Geográficos de Argentina " +
  "(Georef), OpenStreetMap y los puntos marcados por los propios proveedores; cada punto indica con qué " +
  "precisión se ubicó (calle y altura, calle, barrio, centro de la localidad u otros). La ubicación no " +
  "tiene valor legal: ante cualquier diferencia vale el registro de origen.";

// Extensión de los datos (proveedores de todo el país, con la mayoría en el Chubut)
const EXTENSION = { oeste: -72.3, este: -54.5, sur: -54.9, norte: -24.1 };

// Valores comunes de las capas propias (proveedores)
const PROPIA = {
  ws: "economia",
  productor: null, // el mismo responsable
  licencia: LICENCIA,
  acceso: "Sin restricciones de acceso. Licencia CC BY 4.0: https://creativecommons.org/licenses/by/4.0/deed.es",
  linaje: LINAJE,
  frecuencia: "continual",
  escala:
    "Sin escala: cada punto es un domicilio geocodificado. La resolución depende de la precisión con que se " +
    "ubicó (atributo precision): de unos 10 a 50 m con calle y altura hasta varios kilómetros cuando es el " +
    "centro de la localidad.",
  extension: EXTENSION,
  cobertura: "Provincia del Chubut y proveedores radicados en el resto de la Argentina",
  tema: "economy",
  formato: "GeoJSON, CSV, Shapefile (WFS)",
};

const CAPAS = [
  {
    ...PROPIA,
    uuid: "6f1c9a2e-5b8d-4c3e-9a71-0e2d4b6f8a01",
    capa: "economia:proveedores_radicacion",
    titulo: "Proveedores del Estado de la Provincia del Chubut",
    resumen:
      "Ubicación del domicilio legal de cada proveedor inscripto en el Registro Provincial de Proveedores " +
      "del Estado del Chubut, con su tipo de persona (física o jurídica), CUIT, rubros, localidad, " +
      "departamento y la precisión con que se ubicó. Incluye proveedores radicados en otras provincias.",
    proposito:
      "Conocer dónde están los proveedores del Estado provincial y qué rubros cubren en cada localidad, " +
      "para la gestión de compras, la planificación y la consulta pública.",
    palabras: ["proveedores del Estado", "contrataciones públicas", "compras públicas", "registro de proveedores", "rubros", "domicilio legal", "Chubut"],
    tipo: "point",
  },
  {
    ...PROPIA,
    uuid: "6f1c9a2e-5b8d-4c3e-9a71-0e2d4b6f8a02",
    capa: "economia:proveedores_por_localidad",
    titulo: "Proveedores del Estado por localidad - Provincia del Chubut",
    resumen:
      "Cantidad de proveedores inscriptos en el Registro Provincial de Proveedores del Estado del Chubut " +
      "por localidad, separados en personas jurídicas y físicas. El punto de cada localidad es el centro " +
      "de los domicilios de sus proveedores.",
    proposito:
      "Ver de un vistazo cómo se distribuye la oferta de proveedores del Estado en el territorio.",
    palabras: ["proveedores del Estado", "contrataciones públicas", "estadística", "localidades", "Chubut"],
    tipo: "point",
  },
];

// --- Población (Censo 2022, postgis/etl/poblacion_censo2022.sql) ---
const CHUBUT = { oeste: -72.2, este: -63.5, sur: -46.1, norte: -41.9 };
const INDEC = "Instituto Nacional de Estadística y Censos (INDEC)";
const IGN = "Instituto Geográfico Nacional (IGN)";
const POBLACION = {
  ws: "economia",
  productor: `${INDEC}; límites: ${IGN}`,
  licencia:
    "Datos del Censo Nacional de Población, Hogares y Viviendas 2022 (INDEC) y límites del IGN, combinados " +
    "con el Registro Provincial de Proveedores. Se pueden usar citando las fuentes: INDEC, IGN y Nodo IDE " +
    "Economía Chubut. Los proveedores contados se publican bajo CC BY 4.0.",
  acceso: "Sin restricciones de acceso.",
  frecuencia: "irregular",
  fechaDatos: "2022-05-18", // día del Censo 2022 (fecha de referencia de los datos)
  extension: CHUBUT,
  cobertura: "Provincia del Chubut",
  tema: "society",
  formato: "GeoJSON, CSV, Shapefile (WFS)",
  tipo: "polygon",
};
CAPAS.push(
  {
    ...POBLACION,
    uuid: uuidDe("economia:poblacion_departamento"),
    capa: "economia:poblacion_departamento",
    titulo: "Población por departamento (Censo 2022) - Provincia del Chubut",
    resumen:
      "Población de 2010 y 2022, variación, superficie y densidad de cada departamento del Chubut, con la " +
      "cantidad de proveedores del Estado ubicados en él y los proveedores cada 10.000 habitantes.",
    proposito: "Relacionar la oferta de proveedores del Estado con la población de cada departamento.",
    palabras: ["población", "Censo 2022", "densidad", "departamentos", "proveedores del Estado", "Chubut"],
    escala:
      "Datos por departamento (15 unidades). Límites del IGN (capa departamento), que no declara escala; " +
      "la superficie es la que publica el INDEC.",
    linaje:
      "Población 2010 y 2022 y superficie: cuadros del Censo Nacional de Población, Hogares y Viviendas 2022 " +
      "del INDEC (resultados definitivos, provincia del Chubut). Límites: capa departamento del IGN, unida " +
      "por código INDEC. Proveedores: los del Registro Provincial ubicados con más precisión que la provincia, " +
      "contados por intersección espacial (postgis/etl/poblacion_censo2022.sql).",
  },
  {
    ...POBLACION,
    uuid: uuidDe("economia:poblacion_gobierno_local"),
    capa: "economia:poblacion_gobierno_local",
    titulo: "Proveedores por habitante en los gobiernos locales (Censo 2022) - Provincia del Chubut",
    resumen:
      "Población, viviendas, superficie del ejido y densidad de cada municipio y comuna rural del Chubut, " +
      "con la cantidad de proveedores del Estado ubicados en él y los proveedores cada 10.000 habitantes.",
    proposito: "Relacionar la oferta de proveedores del Estado con la población de cada gobierno local.",
    palabras: ["población", "Censo 2022", "gobiernos locales", "municipios", "comunas rurales", "proveedores del Estado", "Chubut"],
    escala:
      "Datos por gobierno local (46 con límite). Límites del IGN (capa municipio), que no declara escala; " +
      "no son los ejidos legales de Catastro. La superficie se calcula sobre esos límites.",
    linaje:
      "Población y viviendas: cuadros por gobierno local del Censo 2022 del INDEC. Límites: capa municipio " +
      "del IGN, unida por código INDEC (scripts/importar-limites-gobiernos-locales.mjs); Aldea Apeleg no " +
      "tiene límite. Proveedores: los del Registro Provincial ubicados con más precisión que la provincia, " +
      "contados por intersección espacial.",
  },
);

// --- Capas nacionales copiadas al nodo (workspace nacional) ---
// Organismo que publica cada servicio de origen (su ContactOrganization en el WMS)
const ORGANISMOS = [
  [/ign\.gob\.ar/, IGN, "del"],
  [/ambiente\.gob\.ar/, "IDE Ambiental - Sistema de Información Ambiental (SInIA), área de Ambiente del Gobierno nacional", "de la"],
  [/shn\.gob\.ar/, "Servicio de Hidrografía Naval (SHN)", "del"],
  [/educacion\.gob\.ar/, "Mapa Educativo Nacional (mapa.educacion.gob.ar)", "del"],
];
// Categoría ISO de cada grupo del catálogo
const TEMAS = {
  "Industria y Servicios": "utilitiesCommunication",
  "Geografía social": "society",
  Transporte: "transportation",
  "Hidrografía y oceanografía": "inlandWaters",
  "Geografía física": "geoscientificInformation",
  Demarcación: "boundaries",
  "Unidades geoestadísticas": "boundaries",
  "Defensa y Seguridad": "society",
  Biota: "biota",
  "Clima y meteorología": "climatologyMeteorologyAtmosphere",
};

function sql(consulta) {
  return execFileSync("docker", ["compose", "exec", "-T", "postgis", "psql", "-U", ENV.POSTGRES_USER || "postgres", "-d", ENV.IDE_DB || "ide", "-tA", "-F", "\t", "-c", consulta], {
    cwd: RAIZ,
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\t"));
}

function nacionales() {
  const catalogo = JSON.parse(readFileSync(`${RAIZ}portal/src/lib/capas-idera.json`, "utf8")).capas;
  const capas = sql("SELECT id, tabla, titulo, grupo, fuente, capa_origen, elementos, actualizado::date FROM nacional.capas ORDER BY grupo, titulo");
  // Extensión real de cada copia
  const extensiones = Object.fromEntries(
    sql(capas.map(([id, tabla]) => `SELECT '${id}', ST_XMin(e), ST_XMax(e), ST_YMin(e), ST_YMax(e) FROM (SELECT ST_Extent(geom) e FROM nacional."${tabla}") x`).join(" UNION ALL ")).map(
      ([id, ...b]) => [id, b.map(Number)],
    ),
  );
  return capas.map(([id, tabla, titulo, grupo, fuente, origen, elementos, fecha]) => {
    const [, organismo, articulo] = ORGANISMOS.find(([re]) => re.test(fuente)) ?? [, new URL(fuente).hostname, "de"];
    const delOrganismo = `${articulo} ${organismo}`;
    const corto = organismo.replace(/ \(.*/, "").replace(/ - .*/, "");
    const [oeste, este, sur, norte] = extensiones[id]?.every((n) => !isNaN(n)) ? extensiones[id] : [CHUBUT.oeste, CHUBUT.este, CHUBUT.sur, CHUBUT.norte];
    const resumen = catalogo.find((c) => c.id === id)?.resumen;
    return {
      ws: "nacional",
      uuid: uuidDe(`nacional:${tabla}`),
      capa: `nacional:${tabla}`,
      visor: id,
      titulo: `${titulo} (recorte al Chubut)`,
      resumen:
        `${resumen ? resumen.replace(/\.?$/, ". ") : ""}Copia de la capa nacional ${delOrganismo} recortada a la ` +
        `provincia del Chubut (${Number(elementos).toLocaleString("es-AR")} elementos), publicada por el nodo para ` +
        "que el visor y los análisis no dependan del servicio de origen.",
      proposito: "Contexto territorial para analizar la oferta de proveedores y la demanda del Estado en el Chubut.",
      palabras: [titulo, grupo, corto, "Chubut"],
      productor: organismo,
      fechaDatos: fecha,
      frecuencia: "weekly",
      escala:
        `El organismo productor no declara la escala de origen en su servicio. Se copia sin ` +
        "simplificar: la resolución es la de los datos de origen.",
      extension: { oeste, este, sur, norte },
      cobertura: "Provincia del Chubut (recorte de la capa nacional)",
      licencia:
        `Datos ${delOrganismo}, redistribuidos sin cambiar su contenido salvo el recorte al Chubut. El uso ` +
        "está sujeto a las condiciones del organismo productor; citar la fuente: " +
        `${organismo}, a través del Nodo IDE Economía Chubut.`,
      acceso: `Sin restricciones de acceso. Servicio de origen: ${fuente}`,
      linaje:
        `Copia de la capa ${origen} del servicio ${fuente} (${organismo}), descargada por WFS y recortada ` +
        "al límite de la provincia del Chubut (scripts/importar-capas-nacionales.mjs, que se programa " +
        `semanal). Última copia: ${fecha}. Si el servicio de origen no responde, queda la copia anterior. ` +
        "El estilo es el del servicio de origen o uno propio del nodo.",
      tema: TEMAS[grupo] ?? "location",
      formato: "GeoJSON, CSV, Shapefile (WFS)",
    };
  });
}

// Identificador fijo de cada ficha, derivado del nombre de la capa
function uuidDe(nombre) {
  const h = createHash("sha1").update(`nodo-ide-economia-chubut:${nombre}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const texto = (s) => `<gco:CharacterString>${esc(s)}</gco:CharacterString>`;
const codigo = (lista, valor) =>
  `<gmd:${lista} codeList="http://standards.iso.org/iso/19139/resources/gmxCodelists.xml#${lista}" codeListValue="${valor}"/>`;

// Organismo productor de los datos (si no es el mismo responsable): solo el nombre
function productor(nombre) {
  return `<gmd:CI_ResponsibleParty>
        <gmd:organisationName>${texto(nombre)}</gmd:organisationName>
        <gmd:role>${codigo("CI_RoleCode", "originator")}</gmd:role>
      </gmd:CI_ResponsibleParty>`;
}

function contacto(rol) {
  return `<gmd:CI_ResponsibleParty>
        <gmd:individualName>${texto(RESPONSABLE.area)}</gmd:individualName>
        <gmd:organisationName>${texto(RESPONSABLE.organizacion)}</gmd:organisationName>
        <gmd:contactInfo><gmd:CI_Contact>
          <gmd:phone><gmd:CI_Telephone><gmd:voice>${texto(RESPONSABLE.telefono)}</gmd:voice></gmd:CI_Telephone></gmd:phone>
          <gmd:address><gmd:CI_Address>
            <gmd:administrativeArea>${texto(RESPONSABLE.provincia)}</gmd:administrativeArea>
            <gmd:country>${texto(RESPONSABLE.pais)}</gmd:country>
            <gmd:electronicMailAddress>${texto(RESPONSABLE.correo)}</gmd:electronicMailAddress>
          </gmd:CI_Address></gmd:address>
          <gmd:onlineResource><gmd:CI_OnlineResource>
            <gmd:linkage><gmd:URL>${esc(PUBLICO)}/</gmd:URL></gmd:linkage>
          </gmd:CI_OnlineResource></gmd:onlineResource>
          <gmd:hoursOfService>${texto(RESPONSABLE.horario)}</gmd:hoursOfService>
        </gmd:CI_Contact></gmd:contactInfo>
        <gmd:role>${codigo("CI_RoleCode", rol)}</gmd:role>
      </gmd:CI_ResponsibleParty>`;
}

function enlace(protocolo, url, nombre, descripcion) {
  return `<gmd:onLine><gmd:CI_OnlineResource>
          <gmd:linkage><gmd:URL>${esc(url)}</gmd:URL></gmd:linkage>
          <gmd:protocol>${texto(protocolo)}</gmd:protocol>
          <gmd:name>${texto(nombre)}</gmd:name>
          <gmd:description>${texto(descripcion)}</gmd:description>
        </gmd:CI_OnlineResource></gmd:onLine>`;
}

function ficha(c) {
  const corto = c.visor ?? c.capa.split(":")[1];
  const wms = `${PUBLICO}/geoserver/${c.ws}/wms`;
  const wfs = `${PUBLICO}/geoserver/${c.ws}/wfs`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<gmd:MD_Metadata xmlns:gmd="http://www.isotc211.org/2005/gmd" xmlns:gco="http://www.isotc211.org/2005/gco"
    xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:xlink="http://www.w3.org/1999/xlink"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <gmd:fileIdentifier>${texto(c.uuid)}</gmd:fileIdentifier>
  <gmd:language><gmd:LanguageCode codeList="http://www.loc.gov/standards/iso639-2/" codeListValue="spa"/></gmd:language>
  <gmd:characterSet>${codigo("MD_CharacterSetCode", "utf8")}</gmd:characterSet>
  <gmd:hierarchyLevel>${codigo("MD_ScopeCode", "dataset")}</gmd:hierarchyLevel>
  <gmd:contact>${contacto("pointOfContact")}</gmd:contact>
  <gmd:dateStamp><gco:Date>${HOY}</gco:Date></gmd:dateStamp>
  <gmd:metadataStandardName>${texto("ISO 19115:2003/19139 - Perfil de Metadatos IDERA")}</gmd:metadataStandardName>
  <gmd:metadataStandardVersion>${texto("1.0")}</gmd:metadataStandardVersion>
  <gmd:referenceSystemInfo><gmd:MD_ReferenceSystem><gmd:referenceSystemIdentifier><gmd:RS_Identifier>
    <gmd:code>${texto("EPSG:4326")}</gmd:code>
    <gmd:codeSpace>${texto("EPSG")}</gmd:codeSpace>
  </gmd:RS_Identifier></gmd:referenceSystemIdentifier></gmd:MD_ReferenceSystem></gmd:referenceSystemInfo>
  <gmd:identificationInfo><gmd:MD_DataIdentification>
    <gmd:citation><gmd:CI_Citation>
      <gmd:title>${texto(c.titulo)}</gmd:title>
      <gmd:date><gmd:CI_Date>
        <gmd:date><gco:Date>${c.fechaDatos ?? HOY}</gco:Date></gmd:date>
        <gmd:dateType>${codigo("CI_DateTypeCode", c.fechaDatos && !c.visor ? "creation" : "revision")}</gmd:dateType>
      </gmd:CI_Date></gmd:date>
      <gmd:identifier><gmd:MD_Identifier><gmd:code>${texto(c.capa)}</gmd:code></gmd:MD_Identifier></gmd:identifier>
    </gmd:CI_Citation></gmd:citation>
    <gmd:abstract>${texto(c.resumen)}</gmd:abstract>
    <gmd:purpose>${texto(c.proposito)}</gmd:purpose>
    <gmd:status>${codigo("MD_ProgressCode", "onGoing")}</gmd:status>
    ${c.productor ? `<gmd:pointOfContact>${productor(c.productor)}</gmd:pointOfContact>\n    ` : ""}<gmd:pointOfContact>${contacto(c.productor ? "distributor" : "custodian")}</gmd:pointOfContact>
    <gmd:resourceMaintenance><gmd:MD_MaintenanceInformation>
      <gmd:maintenanceAndUpdateFrequency>${codigo("MD_MaintenanceFrequencyCode", c.frecuencia)}</gmd:maintenanceAndUpdateFrequency>
    </gmd:MD_MaintenanceInformation></gmd:resourceMaintenance>
    <gmd:graphicOverview><gmd:MD_BrowseGraphic>
      <gmd:fileName>${texto(`${PUBLICO}/api/miniatura/${corto}`)}</gmd:fileName>
      <gmd:fileDescription>${texto("Vista previa sobre la provincia del Chubut")}</gmd:fileDescription>
      <gmd:fileType>${texto("image/png")}</gmd:fileType>
    </gmd:MD_BrowseGraphic></gmd:graphicOverview>
    <gmd:descriptiveKeywords><gmd:MD_Keywords>
      ${c.palabras.map((p) => `<gmd:keyword>${texto(p)}</gmd:keyword>`).join("\n      ")}
      <gmd:type>${codigo("MD_KeywordTypeCode", "theme")}</gmd:type>
    </gmd:MD_Keywords></gmd:descriptiveKeywords>
    <gmd:descriptiveKeywords><gmd:MD_Keywords>
      <gmd:keyword>${texto("Chubut")}</gmd:keyword>
      <gmd:keyword>${texto("Argentina")}</gmd:keyword>
      <gmd:type>${codigo("MD_KeywordTypeCode", "place")}</gmd:type>
    </gmd:MD_Keywords></gmd:descriptiveKeywords>
    <gmd:resourceConstraints><gmd:MD_LegalConstraints>
      <gmd:useLimitation>${texto(c.licencia)}</gmd:useLimitation>
      <gmd:accessConstraints>${codigo("MD_RestrictionCode", "otherRestrictions")}</gmd:accessConstraints>
      <gmd:useConstraints>${codigo("MD_RestrictionCode", c.productor && c.visor ? "otherRestrictions" : "license")}</gmd:useConstraints>
      <gmd:otherConstraints>${texto(c.acceso)}</gmd:otherConstraints>
    </gmd:MD_LegalConstraints></gmd:resourceConstraints>
    <gmd:spatialRepresentationType>${codigo("MD_SpatialRepresentationTypeCode", "vector")}</gmd:spatialRepresentationType>
    <gmd:language><gmd:LanguageCode codeList="http://www.loc.gov/standards/iso639-2/" codeListValue="spa"/></gmd:language>
    <gmd:characterSet>${codigo("MD_CharacterSetCode", "utf8")}</gmd:characterSet>
    <gmd:topicCategory><gmd:MD_TopicCategoryCode>${c.tema}</gmd:MD_TopicCategoryCode></gmd:topicCategory>
    <gmd:extent><gmd:EX_Extent>
      <gmd:description>${texto(c.cobertura)}</gmd:description>
      <gmd:geographicElement><gmd:EX_GeographicBoundingBox>
        <gmd:westBoundLongitude><gco:Decimal>${redondeo(c.extension.oeste)}</gco:Decimal></gmd:westBoundLongitude>
        <gmd:eastBoundLongitude><gco:Decimal>${redondeo(c.extension.este)}</gco:Decimal></gmd:eastBoundLongitude>
        <gmd:southBoundLatitude><gco:Decimal>${redondeo(c.extension.sur)}</gco:Decimal></gmd:southBoundLatitude>
        <gmd:northBoundLatitude><gco:Decimal>${redondeo(c.extension.norte)}</gco:Decimal></gmd:northBoundLatitude>
      </gmd:EX_GeographicBoundingBox></gmd:geographicElement>
    </gmd:EX_Extent></gmd:extent>
    <gmd:supplementalInformation>${texto(`Escala o resolución: ${c.escala} Sistema de referencia: WGS 84 / POSGAR 07 en coordenadas geográficas (EPSG:4326); los servicios también entregan EPSG:3857 y otros.`)}</gmd:supplementalInformation>
  </gmd:MD_DataIdentification></gmd:identificationInfo>
  <gmd:distributionInfo><gmd:MD_Distribution>
    <gmd:distributionFormat><gmd:MD_Format>
      <gmd:name>${texto(c.formato)}</gmd:name>
      <gmd:version>${texto("-")}</gmd:version>
    </gmd:MD_Format></gmd:distributionFormat>
    <gmd:transferOptions><gmd:MD_DigitalTransferOptions>
        ${enlace("OGC:WMS", wms, c.capa, "Servicio de mapas (WMS)")}
        ${enlace("OGC:WFS", wfs, c.capa, "Servicio de entidades vectoriales para consulta y descarga (WFS)")}
        ${enlace("WWW:LINK", `${PUBLICO}/visor?capas=${corto}`, "Ver en el visor del Nodo IDE Economía Chubut", "Visor de mapas")}
    </gmd:MD_DigitalTransferOptions></gmd:transferOptions>
  </gmd:MD_Distribution></gmd:distributionInfo>
  <gmd:dataQualityInfo><gmd:DQ_DataQuality>
    <gmd:scope><gmd:DQ_Scope><gmd:level>${codigo("MD_ScopeCode", "dataset")}</gmd:level></gmd:DQ_Scope></gmd:scope>
    <gmd:lineage><gmd:LI_Lineage><gmd:statement>${texto(c.linaje)}</gmd:statement></gmd:LI_Lineage></gmd:lineage>
  </gmd:DQ_DataQuality></gmd:dataQualityInfo>
</gmd:MD_Metadata>
`;
}

const redondeo = (n) => Math.round(n * 10000) / 10000;

CAPAS.push(...nacionales());

const iVer = process.argv.indexOf("--ver");
if (iVer >= 0) {
  const id = process.argv[iVer + 1];
  const c = id ? CAPAS.find((x) => x.capa.endsWith(`:${id}`) || x.visor === id) : CAPAS[0];
  if (!c) throw new Error(`No hay ficha para ${id}`);
  process.stdout.write(ficha(c));
  process.exit(0);
}

// GeoNetwork exige el token XSRF de su cookie en cada escritura
const usuario = "admin";
const clave = ENV.GEONETWORK_ADMIN_PASSWORD;
if (!clave) throw new Error("Falta GEONETWORK_ADMIN_PASSWORD en .env");
const auth = "Basic " + Buffer.from(`${usuario}:${clave}`).toString("base64");

const me = await fetch(`${API}/me`, { headers: { Authorization: auth, Accept: "application/json" } });
const xsrf = (me.headers.getSetCookie?.() ?? [me.headers.get("set-cookie") ?? ""])
  .map((c) => c.match(/XSRF-TOKEN=([^;]+)/)?.[1])
  .find(Boolean);
if (!me.ok || !xsrf) throw new Error(`No se pudo ingresar a GeoNetwork (HTTP ${me.status}); ¿corriste scripts/configurar-geonetwork.sh?`);

let errores = 0;
console.log(`${CAPAS.length} fichas`);
for (const c of CAPAS) {
  const q = new URLSearchParams({ metadataType: "METADATA", uuidProcessing: "OVERWRITE", publishToAll: "true" });
  const r = await fetch(`${API}/records?${q}`, {
    method: "PUT",
    headers: {
      Authorization: auth,
      Accept: "application/json",
      "Accept-Language": "es",
      "Content-Type": "application/xml",
      "X-XSRF-TOKEN": xsrf,
      Cookie: `XSRF-TOKEN=${xsrf}`,
    },
    body: ficha(c),
  });
  const cuerpo = await r.text();
  if (r.ok && !/"errors":\s*\[\s*\{/.test(cuerpo)) console.log(`  ✓ ${c.titulo}`);
  else {
    errores++;
    console.error(`  ✗ ${c.titulo} (HTTP ${r.status}): ${cuerpo.slice(0, 400)}`);
  }
}
process.exit(errores ? 1 : 0);
