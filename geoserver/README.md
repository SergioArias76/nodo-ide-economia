# GeoServer

Imagen oficial `docker.osgeo.org/geoserver`. El data directory vive en el volumen `geoserver_data`.

## Configuración inicial

`scripts/publicar-geoserver.sh` hace los pasos 2 a 4 vía REST y carga los estilos SLD de `estilos/` (uno por capa, con el mismo nombre). Los pasos manuales quedan como referencia.

1. Ingresar a `https://<dominio>/geoserver/` con `GEOSERVER_ADMIN_USER` / `GEOSERVER_ADMIN_PASSWORD`.
2. **Workspace**: `economia`, URI `https://<dominio>/economia`.
3. **Store PostGIS** `ide_proveedores`:
   - host `postgis`, puerto `5432`, base `ide`, esquema `proveedores`
   - usuario `geoserver_ro` (solo lectura)
4. Publicar las vistas (ver [docs/datos-proveedores.md](../docs/datos-proveedores.md)):
   - `v_proveedores_publico` → `economia:proveedores_radicacion`
   - `v_proveedores_por_localidad` → `economia:proveedores_por_localidad`
   - `v_poblacion_departamento` → `economia:poblacion_departamento` y `v_poblacion_gobierno_local` → `economia:poblacion_gobierno_local` (ver [docs/datos-poblacion.md](../docs/datos-poblacion.md))

   La capa `proveedores_radicacion` tiene una lista fija de atributos: una columna nueva de la vista (como `fuente_datos`, de `postgis/initdb/25-proveedores-api.sql`) no aparece hasta agregarla. Por REST: `POST /rest/reset` (para que relea la vista) y después `PUT /rest/workspaces/economia/featuretypes/proveedores_radicacion` con la lista completa de atributos **y `"enabled": true`**: si el pedido no lo incluye, GeoServer desactiva la capa.
5. Información del servicio (Contact Information, título, resumen) según *Perfil de Metadatos para Servicios OGC – IDERA*.
6. Habilitar cache de teselas (GeoWebCache) en EPSG:3857 para WMTS.

## Seguridad

- `scripts/publicar-geoserver.sh` cambia la contraseña maestra del keystore (la de fábrica es `geoserver`) por `GEOSERVER_MASTER_PASSWORD` del `.env` y deshabilita WCS. WPS no viene instalado en la imagen.
- WFS en nivel `BASIC` (sin transacciones, lo configura el mismo script): la carga se hace por scripts.

## Estilos

- `proveedores_por_localidad`: círculos de área proporcional a la cantidad (diámetro 5 + √n), etiquetas de localidades con 200 o más proveedores siempre y del resto por debajo de 1:2.500.000.
- `proveedores_radicacion`: un punto por proveedor, solo por debajo de 1:1.500.000 (a escala provincial lo resume la capa por localidad).
- `poblacion_departamento` y `poblacion_gobierno_local`: coropletas por clases (densidad y proveedores cada 10.000 habitantes) con el nombre del área. Los genera `scripts/generar-estilos-poblacion.mjs`; la leyenda del visor (`portal/src/lib/config.ts`) repite las clases.
