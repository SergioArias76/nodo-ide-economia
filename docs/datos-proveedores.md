# Datos de prueba: proveedores (paquete QGIS)

Fuente: paquete `QGIS_Proveedores_Chubut_09-09-2026`, generado a partir del padrón SIPPE del 07/09/2026. Se usa como **dato de prueba** del nodo hasta tener una integración directa con el Registro.

El archivo no se versiona: va en `datos/fuentes/proveedores/QGIS_proveedores_puntos.geojson`.

## Contenido

- 12.435 puntos, uno por proveedor, en EPSG:4326, con los rubros agrupados en el campo `rubros` (separados por ` | `).
- Personas físicas (CUIT 20/23/24/27): ~8.400. Personas jurídicas (CUIT 30/33): ~4.000. Hay 6 registros sin CUIT.
- Incluye **CUIT, mail y teléfono**: son datos personales en el caso de personas físicas.

## Precisión de la ubicación

| `precision` | Puntos | Significado |
|---|---|---|
| `calle_altura` | 5.637 | Domicilio exacto |
| `calle_altura_interpolada` | 1.617 | Sobre la calle, altura aproximada |
| `calle_altura_sin_validar` | 287 | Calle correcta, altura estimada |
| `calle_sin_altura` | 365 | Calle, sin número |
| `localidad` | 4.214 | Centro de la localidad |
| `provincia` | 315 | Centro de la provincia (no sirve para mapear) |
| `esquina` | — | Intersección de dos calles ("BELGRANO Y LEWIS JONES"); la agrega la regeocodificación |
| `barrio` | — | Centro del barrio ("Bº 630 VIVIENDAS"), cuando el domicilio no tiene calle; la agrega la regeocodificación |
| `proveedor` | — | Pin que marcó el proveedor en la plataforma del Registro (ver más abajo) |

Las tres primeras (7.541, un 61%) están en el domicilio real. Localidades sin resolver todavía: Sarmiento, Trevelin, Lago Puelo, Gaiman y Rada Tilly (903 proveedores en total). El departamento se obtuvo con la API Georef (INDEC).

## Regeocodificación

Los domicilios que quedaron por localidad o provincia se pueden mejorar con `scripts/geocodificar-domicilios.mjs`:

1. **Georef** (API del Estado): busca en la provincia y se queda con la coincidencia más cercana a la localidad del proveedor, a menos de 25 km. Interpola la altura sobre las cuadras del INDEC y resuelve esquinas.
2. **OpenStreetMap** (Nominatim), si Georef no encuentra: exige que el nombre de la calle devuelta coincida con el pedido. Respeta su política de uso de una consulta por segundo.

Las respuestas quedan en caché en `datos/geocodificacion/`, junto con el listado de lo que no se pudo ubicar (`no-ubicados.csv`). Con `--aplicar` el script guarda las mejoras en `proveedores.domicilio_correccion`, por CUIT y domicilio. La carga del padrón las vuelve a aplicar mientras el domicilio no cambie. En esa misma tabla se pueden cargar correcciones a mano (`fuente_geo = 'manual'`).

### Cuadras numeradas de OpenStreetMap

`scripts/ubicar-por-cuadras-osm.mjs` ubica los proveedores del Chubut que siguen con una ubicación aproximada. Lee las unas 17.000 cuadras numeradas de la provincia (`addr:interpolation`) de `datos/geocodificacion/cuadras-osm.json` y busca en ellas la calle declarada, con los nombres comparados como en el resto de los scripts. Sin `--aplicar` solo mide y muestra qué cambiaría.

- **Control:** sobre 1.845 domicilios que ya ubicaba Georef, la diferencia mediana es de 11 m y el 97,5 % queda a menos de 100 m.
- **Cuadra sin numerar entre dos numeradas:** se calcula con las vecinas (error mediano de 8 m) y sigue como aproximada.
- **Se descarta** lo dudoso: calle y altura repetidas, otro grado militar, un punto lejos del barrio declarado o, en Comodoro Rivadavia, un nombre que no coincide del todo y mueve el punto más de 3 km.

El 2026-12-14 corrigió 467 domicilios, unos 160 de ellos corridos más de 1 km. Antes de aplicar conviene respaldar `proveedores.domicilio` y `proveedores.domicilio_correccion` con `pg_dump`. Después de cargar un padrón nuevo, se corre al final. El mismo día corrigió otros 49 que figuraban como exactos pero estaban en una calle de nombre parecido ("Sarmiento 481" de Trelew en Sarmiento Norte).

**No usar el servidor público de Overpass** (overpass-api.de): bloqueó al nodo de forma permanente el 2026-12-14 por consultas demasiado pesadas. Para renovar las cuadras o sumar otras provincias hay que partir de un extracto de [Geofabrik](https://download.geofabrik.de/south-america/argentina.html), que es el medio previsto para usos masivos, y procesarlo en la máquina.

### Otras provincias

`scripts/extraer-numeracion-osm.sh AAMMDD` baja el extracto de Argentina de Geofabrik (unos 440 MB) y deja en `datos/osm` la numeración de calles. `scripts/ubicar-por-cuadras-provincias.mjs` la usa como en el Chubut y además exige que el punto caiga en el partido del proveedor, porque en el conurbano los partidos vecinos repiten calles. No aplica lo dudoso: localidades donde falla el control (Neuquén, Rosario, Santa Fe), nombres parecidos lejos del punto actual y lo calculado entre dos números.

El 2026-12-14 corrigió 43. Control: de 206 domicilios que ya ubicaba Georef, 192 (93 %) a menos de 100 m.

### Localidad nombrada en el domicilio

`scripts/corregir-localidad-declarada.mjs` revisa los proveedores de otras provincias. Si el domicilio nombra una localidad ("SARMIENTO 709 LOCALIDAD DE LEONES") y el punto está en otra, busca la dirección en la nombrada. Si el padrón dice solo "Buenos Aires" y la dirección existe en varias ciudades, el proveedor pasa al centro de la provincia, con precisión `provincia`: no se muestra en una calle al azar. El 2026-12-14 corrigió 252; de las direcciones que OpenStreetMap también conoce, las 30 coincidieron a menos de 150 m.

## Carga

```bash
docker compose up -d
scripts/cargar-proveedores.sh
```

1. `ogr2ogr` (contenedor GDAL temporal) carga el GeoJSON en `staging.proveedores_qgis`.
2. [`postgis/etl/proveedores_desde_staging.sql`](../postgis/etl/proveedores_desde_staging.sql) reemplaza el contenido de `proveedores.proveedor`, `proveedor_rubro` y `domicilio` en una transacción.

## Actualización con el padrón del SIAFyC

El reporte "Listado de Rubros/Categ/Subcat y Proveedores" del SIAFyC (Excel `.xls`) reemplaza al paquete QGIS como fuente. Va en `datos/fuentes/proveedores/Proveedores.xls`:

```bash
node scripts/importar-padron-siafyc.mjs          # Excel → datos/fuentes/proveedores/padron_siafyc.geojson
bash scripts/cargar-proveedores.sh datos/fuentes/proveedores/padron_siafyc.geojson
node scripts/geocodificar-domicilios.mjs --tipo todos --aplicar   # mejora los nuevos y los que cambiaron de domicilio
```

- El reporte trae una fila por proveedor y rubro, bajo filas de rubro, categoría y subcategoría. Se agrupa por CUIT (sin CUIT, por número de comprobante); con más de un domicilio se usa el legal.
- No trae coordenadas: un proveedor cuyo domicilio no cambió conserva la ubicación que ya tenía en la base (también las geocodificadas y las marcadas a mano). Los nuevos y los que cambiaron de domicilio quedan en el centro de su localidad, hasta que se corra la geocodificación.
- Los que no tienen localidad reconocible ("Región Generica", el nombre de una provincia sin localidad) siguen en el padrón pero sin punto en el mapa; quedan listados en `datos/geocodificacion/padron-sin-localidad.csv`.

## Actualización desde la API del Registro de Proveedores

La plataforma del Registro de Proveedores expone la API de [api-proveedores.md](api-proveedores.md). Trae los proveedores inscriptos en la plataforma nueva (2.664 en noviembre de 2026): son **datos recientes y pisan los del padrón del SIAFyC** para el mismo CUIT. El padrón sigue siendo la base para los que no se reinscribieron. La URL y la clave van en `.env` (`PROVEEDORES_API_URL`, `PROVEEDORES_API_KEY`).

```bash
node scripts/importar-api-proveedores.mjs              # lo modificado desde la última importación
node scripts/importar-api-proveedores.mjs --completo   # todo el padrón de la API
# con la barra de progreso en una ventana propia:
powershell -ExecutionPolicy Bypass -File scripts\geocodificar-en-ventana.ps1 -Script importar-api-proveedores.mjs
```

1. Guarda cada proveedor recibido en `proveedores.api_proveedor` (el último estado, con las bajas) y cada consulta en `proveedores.api_sincronizacion`. La próxima importación pide lo modificado desde el `generado` de la anterior.
2. [`postgis/etl/proveedores_desde_api.sql`](../postgis/etl/proveedores_desde_api.sql) aplica esos datos sobre el padrón: razón social, rubros, contacto, estado y domicilio legal. Los que no estaban en el padrón se agregan. `scripts/cargar-proveedores.sh` lo vuelve a aplicar después de cada carga del Excel, así que una carga del padrón no pisa los datos de la API.
3. La ubicación sale del **domicilio legal de la API**:
   - si es el mismo domicilio que ya estaba ubicado (misma calle con la comparación de [`scripts/lib/calles.mjs`](../scripts/lib/calles.mjs), misma altura y el punto a menos de 15 km del centro de la localidad), se conserva la ubicación;
   - si es nuevo o cambió, va al centro de su localidad (por `localidad_id` de Georef) y lo geocodifica `geocodificar-domicilios.mjs --fuente registro`;
   - si la geocodificación no llega a calle y altura, se usa el **pin que marcó el proveedor** (precisión `proveedor`). Se descartan los pines a menos de 150 m del centro de la localidad (la posición por defecto del mapa de la plataforma: un 26 % en noviembre de 2026), los que caen a más de 15 km (otra localidad) y, si la calle ya está ubicada, los que están a más de 1 km de ella.
4. Las bajas (`estado = 'baja'`) siguen en la base pero no se publican.

En la ficha del visor, el campo **Fuente de los datos** dice si el proveedor viene del Registro de Proveedores o del padrón del SIAFyC.

## Qué se publica

GeoServer solo tiene permiso sobre dos vistas:

| Vista | Capa sugerida | Contenido |
|---|---|---|
| `v_proveedores_publico` | `economia:proveedores_radicacion` | Personas jurídicas y físicas activas con domicilio (calle y altura) en su punto exacto. Columna `tipo_persona` para filtrar (`CQL_FILTER=tipo_persona='fisica'`) y `fuente_datos` (Registro de Proveedores o padrón del SIAFyC). Sin mail ni teléfono, sin bajas ni puntos de precisión `provincia` |
| `v_proveedores_por_localidad` | `economia:proveedores_por_localidad` | Cantidad de proveedores (todos) por localidad |

Las tablas completas, con los datos personales, quedan dentro de la base y solo las lee `ide_admin`.
