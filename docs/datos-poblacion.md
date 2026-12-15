# Población del Censo 2022

Dos capas del workspace `economia` cruzan la población con los proveedores del Estado:

| Capa | Áreas | Color del mapa |
|---|---|---|
| `poblacion_departamento` | Los 15 departamentos del Chubut | Habitantes por km² |
| `poblacion_gobierno_local` | 46 municipios, comisiones de fomento y comunas rurales | Proveedores cada 10.000 habitantes |

Las dos traen la población, la superficie, la densidad, la cantidad de proveedores ubicados en el área y los proveedores cada 10.000 habitantes. La de departamentos suma la población de 2010 y su variación; la de gobiernos locales, las viviendas.

## Fuentes

- **Población:** INDEC, Censo Nacional de Población, Hogares y Viviendas 2022, resultados definitivos ([cuadros del Chubut](https://censo.gob.ar/index.php/datos_definitivos_chubut/)): cuadros 1.5 y 2.5 por departamento y "Viviendas y población según gobierno local" (actualizado al 16/12/2024). Los valores están escritos en `postgis/etl/poblacion_censo2022.sql`; los xlsx originales quedan en `datos/censo2022/` (sin versionar).
- **Límites:** IGN. Departamentos: `nacional.departamento` (de `scripts/importar-capas-nacionales.mjs`). Gobiernos locales: capa `ign:municipio`, copiada por `scripts/importar-limites-gobiernos-locales.mjs` a `base.limite_gobierno_local` (la capa "Gobierno local" del catálogo de IDERA es de puntos). Se unen por el código del INDEC.
- **Proveedores:** todos los del padrón con ubicación (sin los que solo tienen la provincia), contados por el punto dentro del área.

## Limitaciones

- La superficie de los departamentos es la del INDEC; la de los gobiernos locales se calcula del polígono del IGN, que puede no coincidir con el ejido legal.
- Aldea Apeleg no tiene límite en el IGN y "Sin gobierno local" (5.339 habitantes) no es un área: quedan fuera del mapa, aunque sus datos están en `base.censo2022_gobierno_local`.
- Un proveedor ubicado en el centro de su localidad (ubicación aproximada) cuenta en el área donde cae ese centro.

## Actualizar

```bash
node scripts/importar-capas-nacionales.mjs departamento          # si cambiaron los departamentos
node scripts/importar-limites-gobiernos-locales.mjs
docker compose exec -T postgis psql -U postgres -d ide -v ON_ERROR_STOP=1 -f - < postgis/etl/poblacion_censo2022.sql
node scripts/generar-estilos-poblacion.mjs && bash scripts/publicar-geoserver.sh
```

Las vistas cuentan los proveedores en cada consulta: una importación nueva del padrón se ve sin rehacer nada.
