import { connection } from "next/server";

export type RegistroCatalogo = {
  uuid: string;
  titulo: string;
  resumen: string;
};

type HitGeoNetwork = {
  _id: string;
  _source: {
    resourceTitleObject?: { default?: string };
    resourceAbstractObject?: { default?: string };
  };
};

// URL interna (red de Docker); no se expone al navegador.
const GEONETWORK_URL =
  process.env.GEONETWORK_URL ?? "http://localhost:8080/geonetwork";

/** Busca registros en el catálogo vía la API de búsqueda de GeoNetwork 4 (Elasticsearch). */
export async function buscarRegistros(
  texto: string,
  cantidad = 100,
): Promise<RegistroCatalogo[]> {
  await connection();

  const query = texto
    ? {
        multi_match: {
          query: texto,
          fields: [
            "resourceTitleObject.*",
            "resourceAbstractObject.*",
            "tag.*",
          ],
        },
      }
    : { match_all: {} };

  const res = await fetch(`${GEONETWORK_URL}/srv/api/search/records/_search`, {
    method: "POST",
    // Sin Accept-Language, fetch manda "*" y GeoNetwork responde 400 ("Couldn't find 3-letter language code")
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Accept-Language": "es",
    },
    body: JSON.stringify({
      size: cantidad,
      query: {
        bool: { must: [query], filter: [{ term: { isTemplate: "n" } }] },
      },
      _source: ["resourceTitleObject", "resourceAbstractObject"],
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`GeoNetwork respondió ${res.status}`);

  const data: { hits: { hits: HitGeoNetwork[] } } = await res.json();
  const registros = data.hits.hits.map((h) => ({
    uuid: h._id,
    titulo: h._source.resourceTitleObject?.default ?? "(sin título)",
    resumen: h._source.resourceAbstractObject?.default ?? "",
  }));
  // Sin texto: primero las capas propias del nodo y después las copias de capas nacionales, cada grupo
  // por título (con texto se respeta la relevancia)
  if (texto) return registros;
  const copia = (r: RegistroCatalogo) =>
    r.titulo.endsWith("(recorte al Chubut)") ? 1 : 0;
  return registros.sort(
    (a, b) => copia(a) - copia(b) || a.titulo.localeCompare(b.titulo, "es"),
  );
}
