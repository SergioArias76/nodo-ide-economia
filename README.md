# Nodo IDE – Ministerio de Economía (Chubut)

Nodo de **Infraestructura de Datos Espaciales** del Ministerio de Economía de la Provincia del Chubut, a cargo del Área de Transparencia y Normatización de Contrataciones Públicas (Oficina Provincial de Contrataciones, Subsecretaría de Coordinación Financiera).

Objetivo: publicar la información con componente territorial del Ministerio mediante servicios OGC estándar (WMS, WFS, WMTS), documentados con metadatos compatibles con **IDERA**, y en condiciones de federarse con la IDE provincial sin transferir la custodia de los datos.

## Componentes

| Servicio | Tecnología | Ruta pública |
|---|---|---|
| Base de datos geoespacial | PostgreSQL 16 + PostGIS | (interna) |
| Servidor de mapas | GeoServer | `/geoserver/` |
| Catálogo de metadatos | GeoNetwork 4 (+ Elasticsearch) | `/geonetwork/` |
| Geoportal y visor | Next.js + OpenLayers | `/` |
| Ruteo por calles (auto, bicicleta y a pie) | OSRM con el extracto de OpenStreetMap de la Argentina | `/ruteo/` |
| Proxy inverso + TLS | Nginx | puertos 80/443 |

Detalle en [docs/arquitectura.md](docs/arquitectura.md).

## Puesta en marcha (desarrollo local)

Requisitos: Docker y Docker Compose v2.

```bash
cp .env.example .env              # editar contraseñas y dominio
./scripts/generar-cert-dev.sh     # certificado autofirmado para pruebas
docker compose up -d
docker compose ps
```

Luego:

- Visor: https://localhost/
- GeoServer: https://localhost/geoserver/
- GeoNetwork: https://localhost/geonetwork/

> En producción el certificado lo provee el dominio `*.chubut.gob.ar` (ver [docs/despliegue.md](docs/despliegue.md)).

Con el stack levantado, cargar y publicar los datos (paso a paso en [docs/prueba-local.md](docs/prueba-local.md)):

```bash
bash scripts/cargar-proveedores.sh              # padrón de proveedores → PostGIS
node scripts/geocodificar-domicilios.mjs --aplicar   # opcional: mejora las ubicaciones
bash scripts/publicar-geoserver.sh              # capas, estilos y seguridad de GeoServer
bash scripts/configurar-geonetwork.sh           # contraseña de admin de GeoNetwork
node scripts/importar-capas-nacionales.mjs      # copia al nodo las capas nacionales recortadas al Chubut
node scripts/cargar-metadatos-geonetwork.mjs    # fichas de metadatos de todas las capas
bash scripts/preparar-ruteo.sh                  # ruteo por calles (necesita el extracto de OpenStreetMap)
```

La población del Censo 2022 se carga con `postgis/etl/poblacion_censo2022.sql` (ver [docs/datos-poblacion.md](docs/datos-poblacion.md)).

## Visor

Visor propio en `/visor`, con las herramientas del visor de IDERA (mapa.idera.gob.ar) y la identidad del Gobierno del Chubut. Está centrado en la provincia: las capas nacionales y las agregadas se recortan al límite del Chubut (IGN, con 250 m de margen para no perder domicilios sobre la costa), fuera de él el mapa queda velado, el buscador solo trae localidades chubutenses y la consulta, las tablas y el análisis de esas capas piden los datos únicamente dentro de la provincia. Los proveedores son la excepción: se ven, consultan y analizan en todo el país, porque le proveen al Estado chubutense desde cualquier provincia. El límite se regenera con `node scripts/generar-limite-chubut.mjs`.

- **Capas del nodo**: proveedores del Estado (ícono por domicilio: edificio para persona jurídica, persona para física; con filtros por persona jurídica o física, por localidad y por rubro), cantidad de proveedores por localidad, y población del Censo 2022 por departamento y por gobierno local con densidad y proveedores cada 10.000 habitantes (coropletas por clases, con leyenda).
- **Capas nacionales** del catálogo de IDERA agrupadas por tema (escuelas, hospitales, edificios gubernamentales, transporte, energía, hidrografía…), 86 en total, con opacidad, leyenda y zoom a la extensión.
- **Emergencias y alertas**: alertas meteorológicas vigentes del SMN sobre el Chubut (las junta `/api/alertas` desde el feed CAP oficial cada 10 minutos, con nivel, vigencia y recomendaciones), focos de calor de la última semana, áreas quemadas, peligro de incendio del día (Copernicus GWIS), zonas inundables por crecida de 100 años y pronóstico de crecidas (Copernicus GloFAS). Se superponen a los proveedores y las alertas del SMN entran en el análisis geográfico (por ejemplo, qué proveedores quedan dentro de una alerta). Las fuentes están en `portal/src/lib/capas-alertas.ts`.
- **Mapas base**: OpenStreetMap (por defecto), Argenmap del IGN (normal, gris y oscuro) o sin mapa base.
- **Herramientas**: búsqueda de localidades, consulta de datos con clic, medición de distancias y superficies, dibujo (con exportación a GeoJSON), grilla de coordenadas, mi ubicación, captura PNG e impresión en PDF.
- **Análisis geográfico**, con las funciones y el comportamiento del geoportal estadístico del INDEC:
  - Conteo por área (exacto, lo cuenta el servidor), estadísticas (cuenta, suma, promedio, máximo o mínimo de un campo, en total o sumarizadas por otro campo; los rubros se cuentan uno por uno), área de influencia (comparable con otra capa: por ejemplo, cuántos proveedores del rubro "Cuidador a domicilio" quedan a menos de 1 km de cada edificio de salud y cuál es el más cercano a cada proveedor; con "Disolver áreas de influencia" en la capa de resultado), superposición elemento por elemento (intersección, diferencia, unión), distancias desde uno o más lugares marcados (en línea recta o por red vial a pie, en bicicleta o en vehículo, con duración; por calles las líneas siguen el camino y respetan las manos), tiempo de llegada (qué elementos llegan a un lugar por calles y rutas en menos de 15 minutos a 2 horas, del más cercano al más lejano: por ejemplo, proveedores de un rubro que pueden asistir en una emergencia; descarta antes por distancia en línea recta los que no pueden llegar y rutea hasta 500) y geometrías derivadas (centroide, envolvente, centro de masa, punto en el elemento).
  - Área de análisis: extensión del mapa, toda la capa o un área dibujada; se aplica en el servidor (WFS con `INTERSECTS`).
  - Capas de entrada: las encendidas del nodo, con sus filtros (por ejemplo, proveedores de un rubro), las nacionales que publican WFS (52 de 86, como edificios de seguridad, escuelas o salud), archivos, dibujos y resultados anteriores.
  - Panel de datos a la derecha, como el del INDEC: tablas de estadísticas, distancias y atributos de cualquier capa analizable, con columnas ordenables, descarga CSV y clic en la fila para ir al elemento. En distancias y tiempo de llegada por calles, la fila muestra el camino y el ícono del modo de viaje lo recorre (sin animación con "Reducir movimiento"). Las capas de resultado tienen color, tabla de atributos y descarga GeoJSON.
  - Se calcula en el navegador con Turf; la red vial usa el ruteo propio del nodo (OSRM detrás de nginx en `/ruteo/`, armado con `scripts/preparar-ruteo.sh`), con la misma forma de URL que el servidor público routing.openstreetmap.de.
- **Capas nacionales copiadas al nodo**: las 52 que publican WFS se copian recortadas al Chubut con su estilo original (`node scripts/importar-capas-nacionales.mjs`, programado semanal) y el visor las sirve desde el nodo, sin depender de que el servicio de origen responda; las demás se piden al organismo.
- **Metadatos**: cada capa del nodo (proveedores, población y las 52 copias nacionales) tiene su ficha en GeoNetwork con el perfil IDERA: organismo productor, fecha, escala o resolución, sistema de referencia, cobertura, restricciones de uso, linaje y condiciones de acceso (`node scripts/cargar-metadatos-geonetwork.mjs`). Se cosechan por CSW.
- **Agregar capas** de otros servicios WMS o de archivos GeoJSON, KML, GPX y Shapefile.
- **Accesibilidad**: texto grande, alto contraste, movimiento reducido y uso completo con teclado.
- El estado del mapa (zoom, centro, base, capas y filtros) queda en la URL, así se puede compartir.

Diseño: [PRODUCT.md](PRODUCT.md) y [DESIGN.md](DESIGN.md). El catálogo de IDERA se regenera con `node scripts/actualizar-capas-idera.mjs`.

## Ubicación manual de proveedores

Pantalla interna en `/ubicaciones` para ubicar en el mapa a los proveedores que la geocodificación dejó en el centro de su localidad o de su provincia (domicilios como "MZA 5 LOTE 2" o "CHACRA 204"). Se elige un proveedor, se busca la dirección o se marca el punto en el mapa (con imagen satelital como ayuda) y se guarda.

- Pide el usuario y la contraseña `UBICACIONES_USUARIO` / `UBICACIONES_PASSWORD` del `.env`, y nginx no la sirve por el túnel de Cloudflare.
- Lo marcado queda en `proveedores.domicilio_correccion` con fuente `manual`: el visor lo muestra en el momento y la carga del padrón (Excel o API) lo vuelve a aplicar mientras el domicilio del proveedor no cambie. Si cambia, el proveedor vuelve a quedar pendiente.
- Se conecta con el usuario de base `ide_ubicaciones`, que solo lee los proveedores (sin mail ni teléfono) y guarda correcciones. En una base existente se crea con `bash scripts/crear-usuario-ubicaciones.sh`.

## Estructura del repositorio

```
docs/            Documentación: contexto, arquitectura, despliegue, roadmap, convenciones, datos y API
nginx/           Plantilla de proxy inverso y certificados (no versionados)
postgis/initdb/  Inicialización de la base (esquemas, roles, vistas públicas, BD de GeoNetwork)
postgis/etl/     Pasaje de los datos cargados (staging) al modelo
geoserver/       Notas de GeoServer y estilos SLD (geoserver/estilos/)
geonetwork/      Notas y configuración del catálogo
portal/          Geoportal Next.js (inicio, visor, catálogo); marca en portal/public/marca/
scripts/         Carga, geocodificación, publicación, respaldo y utilidades
datos/           Datos de trabajo locales y cachés de geocodificación (no versionados)
```

| Script | Qué hace |
|---|---|
| `generar-cert-dev.sh` | Certificado autofirmado para `https://localhost` |
| `cargar-proveedores.sh` | Carga el padrón de proveedores en PostGIS y reaplica las correcciones de ubicación |
| `geocodificar-domicilios.mjs` | Vuelve a ubicar domicilios por calle y altura (Georef y OpenStreetMap) |
| `ubicar-por-cuadras-osm.mjs` | Ubica por calle y altura, con las cuadras numeradas de OpenStreetMap, los proveedores del Chubut con ubicación aproximada |
| `extraer-numeracion-osm.sh` | Prepara la numeración de calles del país desde el extracto de Geofabrik |
| `ubicar-por-cuadras-provincias.mjs` | Ubica por calle y altura, con esa numeración, los proveedores de otras provincias |
| `cerrar-huecos-estilos.mjs` | Corrige los estilos nacionales que desaparecen en algunos zooms |
| `corregir-localidad-declarada.mjs` | Corrige proveedores de otras provincias ubicados en una localidad que no es la de su domicilio |
| `publicar-geoserver.sh` | Workspace, store, capas, estilos y ajustes de seguridad de GeoServer |
| `configurar-geonetwork.sh` | Reemplaza la contraseña de fábrica de GeoNetwork |
| `actualizar-capas-idera.mjs` | Regenera el catálogo de capas nacionales del visor |
| `generar-limite-chubut.mjs` | Regenera el límite del Chubut que recorta y filtra las capas del visor |
| `preparar-ruteo.sh` | Arma el ruteo propio por calles (OSRM: auto, bicicleta y a pie) desde el extracto de OpenStreetMap de la Argentina |
| `importar-limites-gobiernos-locales.mjs` | Copia al nodo los límites de los gobiernos locales del Chubut (capa `municipio` del IGN) |
| `generar-estilos-poblacion.mjs` | Genera los estilos de las capas de población (coropletas por clases) |
| `importar-capas-nacionales.mjs` | Copia al nodo (esquema y workspace `nacional`) las capas nacionales con WFS recortadas al Chubut, con el estilo de origen; programarlo semanal |
| `crear-usuario-ubicaciones.sh` | Crea en una base existente el usuario de la pantalla de ubicación manual |
| `generar-estilos-nacionales.mjs` | Genera los íconos y estilos propios de las capas nacionales de puntos |
| `backup.sh` | Respaldo de la base y de los datos de GeoServer y GeoNetwork |

## Documentación

- [Contexto y solicitud de servidor](docs/contexto.md)
- [Lineamientos IDERA aplicados](docs/idera.md)
- [Arquitectura](docs/arquitectura.md)
- [Prueba local (Windows)](docs/prueba-local.md)
- [Despliegue](docs/despliegue.md)
- [Convenciones de datos y metadatos](docs/convenciones.md)
- [Población del Censo 2022](docs/datos-poblacion.md)
- [Datos de prueba: proveedores](docs/datos-proveedores.md)
- [API de proveedores (propuesta)](docs/api-proveedores.md)
- [Hoja de ruta](docs/roadmap.md)
