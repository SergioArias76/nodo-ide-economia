#!/usr/bin/env bash
# Prepara la numeración de calles de OpenStreetMap que usa ubicar-por-cuadras-provincias.mjs, a partir del extracto de
# Argentina de Geofabrik (unos 440 MB). Es el medio previsto para usos masivos: el servidor público de Overpass
# bloqueó al nodo el 2026-12-14. Deja en datos/osm: puntos.jsonl, lineas.jsonl y edificios.jsonl.
#
# Uso, desde la raíz del repo:
#   scripts/extraer-numeracion-osm.sh 261213    # fecha del extracto (AAMMDD), ver la lista en
#                                               # https://download.geofabrik.de/south-america/argentina/
set -euo pipefail
FECHA="${1:?Falta la fecha del extracto (AAMMDD)}"
GDAL_IMAGE="${GDAL_IMAGE:-ghcr.io/osgeo/gdal:ubuntu-small-latest}"
cd "$(dirname "$0")/.."
mkdir -p datos/osm
cd datos/osm
PBF="argentina-$FECHA.osm.pbf"
URL="https://download.geofabrik.de/south-america/argentina/$PBF"
if ! [ -f "$PBF" ] || ! curl -sfL "$URL.md5" | md5sum -c - >/dev/null; then
  curl -fL -C - -o "$PBF" "$URL"
  curl -sfL "$URL.md5" | md5sum -c -
fi

cat > osmconf.ini <<'INI'
closed_ways_are_polygons=building,amenity,shop,office,landuse,leisure
attribute_name_laundering=no
report_all_nodes=no
report_all_ways=no
[points]
attributes=addr:housenumber,addr:street
other_tags=no
[lines]
attributes=addr:interpolation
other_tags=no
[multipolygons]
attributes=addr:housenumber,addr:street
other_tags=no
[multilinestrings]
other_tags=no
[other_relations]
other_tags=no
INI

# En Git Bash, la ruta de Windows y sin traducir las de adentro del contenedor
export MSYS_NO_PATHCONV=1
AQUI="$(pwd -W 2>/dev/null || pwd)"
extraer() { rm -f "$1"; docker run --rm -v "$AQUI:/d" -w /d "$GDAL_IMAGE" ogr2ogr -f GeoJSONSeq "$1" "$PBF" "${@:2}" -oo CONFIG_FILE=/d/osmconf.ini; }
NUMERO='"addr:housenumber" IS NOT NULL AND "addr:street" IS NOT NULL'
extraer puntos.jsonl points -where "$NUMERO" -lco COORDINATE_PRECISION=7
extraer lineas.jsonl lines -where '"addr:interpolation" IS NOT NULL' -lco COORDINATE_PRECISION=7
extraer edificios.jsonl -dialect SQLite -sql "SELECT \"addr:housenumber\", \"addr:street\", ST_Centroid(geometry) FROM multipolygons WHERE $NUMERO"
wc -l ./*.jsonl
