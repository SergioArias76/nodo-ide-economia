-- Población del Censo 2022 (INDEC, resultados definitivos) por departamento y por gobierno local del Chubut,
-- unida a las geometrías del IGN (nacional.departamento, de scripts/importar-capas-nacionales.mjs, y
-- base.limite_gobierno_local, de scripts/importar-limites-gobiernos-locales.mjs: correrlos antes) y a la
-- cantidad de proveedores del Estado de cada área. Aldea Apeleg no tiene polígono en el IGN: queda fuera
-- del mapa (su población sigue en base.censo2022_gobierno_local), igual que "Sin gobierno local".
--
-- Fuentes (https://censo.gob.ar/index.php/datos_definitivos_chubut/):
--   c2022_chubut_est_c1_5.xlsx  Cuadro 1.5: población por departamento, 2010 y 2022
--   c2022_chubut_est_c2_5.xlsx  Cuadro 2.5: superficie (km²) y densidad por departamento, 2022
--   c2022_chubut_gobierno_local_c1.xlsx  Viviendas y población según gobierno local, 2022 (act. 16/12/2024)
-- En los cuadros, "-" es cero absoluto: se carga como 0.
--
-- Se puede correr más de una vez (recarga los datos y rehace las vistas):
--   docker compose exec -T postgis psql -U postgres -d ide -v ON_ERROR_STOP=1 -f - < postgis/etl/poblacion_censo2022.sql
-- Después, scripts/publicar-geoserver.sh publica las capas.

BEGIN;

CREATE TABLE IF NOT EXISTS base.censo2022_departamento (
  codigo          text PRIMARY KEY,       -- código INDEC del departamento (26007…)
  departamento    text NOT NULL,
  poblacion_2010  integer NOT NULL,
  poblacion_2022  integer NOT NULL,
  superficie_km2  numeric NOT NULL        -- la del INDEC (Cuadro 2.5), no la calculada del polígono
);

CREATE TABLE IF NOT EXISTS base.censo2022_gobierno_local (
  codigo                       text PRIMARY KEY,  -- código INDEC del gobierno local (260007…); 260000: sin gobierno local
  categoria                    text,              -- M1, M2, CF, CR (ver el cuadro del INDEC)
  gobierno_local               text NOT NULL,
  viviendas                    integer NOT NULL,
  poblacion                    integer NOT NULL,
  viviendas_particulares       integer NOT NULL,
  poblacion_viv_particulares   integer NOT NULL,
  viviendas_colectivas         integer NOT NULL,
  poblacion_viv_colectivas     integer NOT NULL,
  poblacion_situacion_calle    integer NOT NULL
);

TRUNCATE base.censo2022_departamento, base.censo2022_gobierno_local;

INSERT INTO base.censo2022_departamento (codigo, departamento, poblacion_2010, poblacion_2022, superficie_km2) VALUES
('26007', 'Biedma', 82883, 103173, 12892.9),
  ('26014', 'Cushamen', 20919, 28209, 16295.7),
  ('26021', 'Escalante', 186583, 215453, 14272.7),
  ('26028', 'Florentino Ameghino', 1627, 1786, 15860.1),
  ('26035', 'Futaleufú', 43076, 50316, 9153.4),
  ('26042', 'Gaiman', 11141, 12639, 11618.5),
  ('26049', 'Gastre', 1427, 1195, 15979.1),
  ('26056', 'Languiñeo', 3085, 2884, 14788.4),
  ('26063', 'Mártires', 778, 754, 15637.5),
  ('26070', 'Paso de Indios', 1867, 1886, 22222.4),
  ('26077', 'Rawson', 131313, 145763, 4135.4),
  ('26084', 'Río Senguer', 5979, 6366, 22869.4),
  ('26091', 'Sarmiento', 11396, 14596, 14544.7),
  ('26098', 'Tehuelches', 5390, 5978, 14596.2),
  ('26105', 'Telsen', 1644, 1623, 19435.8);

INSERT INTO base.censo2022_gobierno_local VALUES
('260000', NULL, 'Sin Gobierno Local', 3705, 5339, 3696, 5057, 9, 282, 0),
  ('265014', 'CF', '28 de Julio', 258, 609, 254, 579, 4, 30, 0),
  ('265007', 'CF', 'Gualjaina', 543, 1045, 541, 1038, 2, 7, 0),
  ('265021', 'CF', 'Paso de Indios', 605, 1367, 604, 1365, 1, 2, 0),
  ('265028', 'CF', 'Puerto Pirámides', 243, 524, 237, 507, 6, 17, 0),
  ('268140', 'CR', 'Aldea Apeleg', 75, 142, 74, 137, 1, 5, 0),
  ('268091', 'CR', 'Aldea Beleiro', 96, 199, 96, 199, 0, 0, 0),
  ('268049', 'CR', 'Aldea Epulef', 104, 166, 104, 166, 0, 0, 0),
  ('268119', 'CR', 'Buen Pasto', 57, 88, 57, 88, 0, 0, 0),
  ('268056', 'CR', 'Carrenleufú', 198, 320, 198, 320, 0, 0, 0),
  ('268021', 'CR', 'Cerro Centinela', 102, 80, 102, 80, 0, 0, 0),
  ('268063', 'CR', 'Colan Conhué', 136, 246, 136, 246, 0, 0, 0),
  ('268014', 'CR', 'Cushamen', 354, 983, 350, 961, 4, 22, 0),
  ('268028', 'CR', 'Dique Florentino Ameghino', 109, 183, 108, 182, 1, 1, 0),
  ('268098', 'CR', 'Doctor Ricardo Rojas', 117, 234, 117, 234, 0, 0, 0),
  ('268147', 'CR', 'Dr. Atilio Oscar Viglione', 99, 184, 99, 184, 0, 0, 0),
  ('268105', 'CR', 'Facundo', 133, 256, 132, 255, 1, 1, 0),
  ('268126', 'CR', 'Gan Gan', 351, 768, 349, 756, 2, 12, 0),
  ('268035', 'CR', 'Gastre', 338, 612, 336, 608, 2, 4, 0),
  ('268112', 'CR', 'Lago Blanco', 113, 227, 113, 227, 0, 0, 0),
  ('268042', 'CR', 'Lagunita Salada', 118, 154, 118, 154, 0, 0, 0),
  ('268077', 'CR', 'Las Plumas', 253, 589, 251, 579, 2, 10, 0),
  ('268084', 'CR', 'Los Altares', 120, 202, 120, 202, 0, 0, 0),
  ('268070', 'CR', 'Paso del Sapo', 256, 514, 253, 500, 3, 14, 0),
  ('268133', 'CR', 'Telsen', 369, 577, 367, 574, 2, 3, 0),
  ('260049', 'M1', 'Comodoro Rivadavia', 77175, 201854, 77130, 201230, 45, 624, 0),
  ('260077', 'M1', 'Esquel', 15215, 37261, 15181, 37012, 34, 249, 0),
  ('260098', 'M1', 'Gaiman', 3061, 7851, 3053, 7755, 8, 96, 0),
  ('260007', 'M1', 'Puerto Madryn', 40426, 102505, 40384, 102155, 42, 306, 44),
  ('260056', 'M1', 'Rada Tilly', 5744, 13494, 5744, 13494, 0, 0, 0),
  ('260112', 'M1', 'Rawson', 17545, 38652, 17524, 38129, 21, 523, 0),
  ('260140', 'M1', 'Sarmiento', 5535, 14394, 5523, 14275, 12, 119, 0),
  ('260119', 'M1', 'Trelew', 43188, 106796, 43153, 106218, 35, 578, 0),
  ('260084', 'M1', 'Trevelin', 4538, 10812, 4517, 10726, 21, 86, 0),
  ('260126', 'M2', 'Alto Río Senguer', 888, 1701, 886, 1689, 2, 12, 0),
  ('260063', 'M2', 'Camarones', 739, 1638, 738, 1634, 1, 4, 0),
  ('260014', 'M2', 'Cholila', 1423, 2831, 1421, 2827, 2, 4, 0),
  ('260070', 'M2', 'Corcovado', 762, 1616, 760, 1611, 2, 5, 0),
  ('260091', 'M2', 'Dolavon', 1646, 3967, 1644, 3960, 2, 7, 0),
  ('260021', 'M2', 'El Hoyo', 1872, 4210, 1870, 4206, 2, 4, 0),
  ('260028', 'M2', 'El Maitén', 2150, 4885, 2142, 4857, 8, 28, 0),
  ('260035', 'M2', 'Epuyén', 1245, 2413, 1245, 2413, 0, 0, 0),
  ('260147', 'M2', 'Gobernador Costa', 1276, 2717, 1272, 2704, 4, 13, 0),
  ('260154', 'M2', 'José de San Martín', 853, 1610, 849, 1592, 4, 18, 0),
  ('260042', 'M2', 'Lago Puelo', 4576, 10083, 4566, 10054, 10, 29, 0),
  ('260133', 'M2', 'Río Mayo', 1224, 3164, 1224, 3164, 0, 0, 0),
  ('260161', 'M2', 'Río Pico', 727, 1300, 727, 1300, 0, 0, 0),
  ('260105', 'M2', 'Tecka', 582, 1259, 580, 1251, 2, 8, 0);

-- Proveedores ubicados (sin los que solo tienen la provincia), para contarlos por área
CREATE OR REPLACE VIEW proveedores.v_proveedores_ubicados AS
SELECT d.proveedor_id, p.tipo_persona, d.geom
FROM proveedores.domicilio d
JOIN proveedores.proveedor p ON p.id = d.proveedor_id
WHERE d.precision <> 'provincia';

CREATE OR REPLACE VIEW proveedores.v_poblacion_departamento AS
SELECT row_number() OVER (ORDER BY c.codigo) AS id,
       c.codigo, c.departamento,
       c.poblacion_2022, c.poblacion_2010,
       c.poblacion_2022 - c.poblacion_2010 AS variacion,
       round(100.0 * (c.poblacion_2022 - c.poblacion_2010) / c.poblacion_2010, 1) AS variacion_pct,
       c.superficie_km2,
       round(c.poblacion_2022 / c.superficie_km2, 1) AS densidad,
       pr.cant_proveedores,
       round(10000.0 * pr.cant_proveedores / c.poblacion_2022, 1) AS proveedores_10mil,
       ST_Multi(g.geom)::geometry(MultiPolygon, 4326) AS geom
FROM base.censo2022_departamento c
JOIN nacional.departamento g ON g.codigo_indec = c.codigo
CROSS JOIN LATERAL (
  SELECT count(*)::integer AS cant_proveedores FROM proveedores.v_proveedores_ubicados u WHERE ST_Intersects(g.geom, u.geom)
) pr;

CREATE OR REPLACE VIEW proveedores.v_poblacion_gobierno_local AS
SELECT row_number() OVER (ORDER BY c.codigo) AS id,
       c.codigo, c.gobierno_local, c.categoria,
       CASE c.categoria WHEN 'M1' THEN 'Municipio de 1.ª categoría' WHEN 'M2' THEN 'Municipio de 2.ª categoría'
                        WHEN 'CF' THEN 'Comisión de fomento' WHEN 'CR' THEN 'Comuna rural' END AS tipo,
       c.poblacion, c.viviendas,
       round((ST_Area(g.geom::geography) / 1e6)::numeric, 1) AS superficie_km2,
       round((c.poblacion / (ST_Area(g.geom::geography) / 1e6))::numeric, 1) AS densidad,
       pr.cant_proveedores,
       round(10000.0 * pr.cant_proveedores / c.poblacion, 1) AS proveedores_10mil,
       g.geom
FROM base.censo2022_gobierno_local c
JOIN base.limite_gobierno_local g ON g.codigo = c.codigo
CROSS JOIN LATERAL (
  SELECT count(*)::integer AS cant_proveedores FROM proveedores.v_proveedores_ubicados u WHERE ST_Intersects(g.geom, u.geom)
) pr;

-- La vista auxiliar no se publica: tiene el id de cada proveedor
REVOKE ALL ON proveedores.v_proveedores_ubicados FROM geoserver_ro;
GRANT SELECT ON proveedores.v_poblacion_departamento, proveedores.v_poblacion_gobierno_local TO geoserver_ro;

COMMIT;
