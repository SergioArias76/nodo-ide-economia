#!/usr/bin/env bash
# Prepara el ruteo propio del nodo (OSRM) a partir del extracto de OpenStreetMap de la Argentina: un grafo
# por modo de viaje (auto, bicicleta, a pie) en datos/osrm/<modo>/, que sirven los servicios osrm-* del
# docker-compose.yml. Algoritmo MLD (extract, partition, customize).
#
# Por qué propio: el visor usaba el servidor público routing.openstreetmap.de, que se cae o corta a quien
# le pide mucho, y dibujar el camino de cada resultado necesita un pedido por elemento.
#
# Uso: bash scripts/preparar-ruteo.sh [ruta/al/extracto.osm.pbf]
#   Sin argumento usa el más nuevo de datos/osm/argentina-*.osm.pbf. El extracto se baja de Geofabrik:
#   https://download.geofabrik.de/south-america/argentina-latest.osm.pbf (~450 MB).
# Necesita unos 6 GB de memoria libre para Docker y ~10 GB de disco; tarda varios minutos por modo.
# Al terminar: docker compose up -d osrm-car osrm-bike osrm-foot
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGEN="ghcr.io/project-osrm/osrm-backend:${OSRM_VERSION:-v6.0.0}"
PBF="${1:-$(ls -t datos/osm/argentina-*.osm.pbf 2>/dev/null | head -1)}"
[ -f "$PBF" ] || { echo "No encuentro el extracto (.osm.pbf). Bajalo de Geofabrik a datos/osm/."; exit 1; }
echo "Extracto: $PBF"

# modo del visor | perfil de OSRM
for par in car:car bike:bicycle foot:foot; do
  modo="${par%%:*}"; perfil="${par##*:}"
  dir="datos/osrm/$modo"
  echo "== $modo (perfil $perfil)"
  rm -rf "$dir.nuevo" && mkdir -p "$dir.nuevo"
  cp "$PBF" "$dir.nuevo/red.osm.pbf"
  # MSYS_NO_PATHCONV: en Git Bash, que no convierta las rutas del contenedor (/datos, /opt) a rutas de Windows
  correr() { MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd)/$dir.nuevo:/datos" "$IMAGEN" "$@"; }
  correr osrm-extract -p "/opt/$perfil.lua" /datos/red.osm.pbf
  correr osrm-partition /datos/red.osrm
  correr osrm-customize /datos/red.osrm
  rm "$dir.nuevo/red.osm.pbf"
  # Se reemplaza al final: si algo falla, el grafo anterior sigue sirviendo
  rm -rf "$dir" && mv "$dir.nuevo" "$dir"
  echo "   listo: $(du -sh "$dir" | cut -f1)"
done
echo "Ruteo preparado. Reiniciar los servicios: docker compose up -d --force-recreate osrm-car osrm-bike osrm-foot"
