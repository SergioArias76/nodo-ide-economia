# Hoja de ruta

## Fase 0 – Preparación (en curso)
- [x] Nota de solicitud de servidor
- [x] Repositorio y stack Docker Compose base
- [x] Portal Next.js base (inicio, visor, catálogo)
- [x] Levantar el stack en entorno local y validar (Windows + Docker, ver prueba-local.md)
- [ ] Definir subdominio y origen del certificado con la DGOI

## Fase 1 – Infraestructura
- [ ] Recepción del servidor y hardening básico (SSH por clave, ufw, actualizaciones automáticas)
- [ ] Despliegue del stack
- [ ] Backups automáticos y monitoreo básico (healthchecks)

## Fase 2 – Primeras capas
- [x] Modelo de datos `proveedores` y carga de prueba desde el paquete QGIS (SIPPE 07/09/2026)
- [x] Probar la carga con el stack levantado
- [ ] Integración directa con el Registro (reemplazar el paquete QGIS): API propuesta en api-proveedores.md. Mientras tanto, el reporte Excel del SIAFyC se carga con scripts/importar-padron-siafyc.mjs
- [x] Mejorar la geocodificación (regeocodificación con Georef y OpenStreetMap: 1.578 personas físicas mejor ubicadas)
- [ ] Corregir a mano los 1.805 domicilios que no se pudieron ubicar (barrios, chacras, rutas)
- [x] Publicación WMS/WFS de `economia:proveedores_*` (WFS en nivel BASIC, sin transacciones)
- [x] Estilos SLD institucionales

## Fase 3 – Catálogo y federación
- [x] Registros de metadatos en GeoNetwork (perfil IDERA) de todas las capas del nodo: proveedores, población y las 52 copias de capas nacionales (`node scripts/cargar-metadatos-geonetwork.mjs`, volver a correrlo después de copiar capas nuevas). Cada ficha lleva organismo productor, fecha, escala o resolución, sistema de referencia, cobertura, restricciones de uso, linaje y condiciones de acceso
- [ ] Ficha de metadatos de servicio (WMS/WFS) y datos de contacto completos (dirección, correo y teléfono del área)
- [ ] Alta del nodo ante la IDE provincial e IDERA
- [ ] Harvesting/CSW habilitado

## Fase 4 – Consumo
- [x] Visor con las herramientas del de IDERA, capas nacionales por tema, consulta GetFeatureInfo e identidad provincial
- [x] Visor: análisis geográfico como el geoportal del INDEC (conteo, estadísticas, área de influencia, superposición, distancias, geometrías derivadas)
- [ ] Visor: capas de la IDE Chubut y búsqueda de proveedores por nombre, CUIT o rubro
- [ ] Integración con tableros de gestión del Ministerio

## Catálogo temático: capas por grupo y prioridad

Matriz de planificación interna del catálogo (diciembre de 2026). El visor sigue mostrando los grupos de
IDERA; esta matriz ordena qué falta cargar según la lógica del Ministerio. Toda capa nueva lleva su ficha
de metadatos con los ocho datos de arriba. Los organismos de la última columna son orientativos: hay que
confirmar el área exacta en cada caso.

| Grupo | Prioridad | En el nodo | Falta | Dónde pedirlo |
|---|---|---|---|---|
| Administración territorial | Alta | Departamentos, gobiernos locales, localidades (BAHRA y censales), plantas urbanas | Ejidos legales | Dirección General de Catastro |
| Demografía | Alta | Población 2010 y 2022, densidad y proveedores por habitante por departamento y gobierno local; geometría de los radios censales | Población 2022 por radio censal; proyecciones | INDEC (base de radios del Censo 2022); Dirección de Estadística y Censos del Chubut |
| Infraestructura económica | Alta | Puertos, aeropuertos y aeródromos, centrales eléctricas, líneas de transmisión, ductos | Parques industriales | Ministerio de Producción del Chubut; Registro Nacional de Parques Industriales |
| Logística | Alta | Rutas nacionales y provinciales, ferrocarril, puentes, terminales de ómnibus; ruteo por calles propio (OSRM) | Centros de distribución; red vial jerarquizada | Vialidad Provincial y Vialidad Nacional; relevamiento propio de depósitos |
| Actividad productiva | Media | Hidrocarburos (áreas, yacimientos, pozos), áreas de fabricación | Uso del suelo, áreas agrícolas y ganaderas, pesca | INTA, Ministerio de Producción, Subsecretaría de Pesca |
| Demanda pública | Muy alta | Escuelas, universidades, salud, edificios gubernamentales, seguridad, bomberos, cárceles, cultura, deporte | Obras públicas en ejecución; organismos provinciales con su dirección | Ministerio de Infraestructura; Secretaría General de Gobierno |
| Contrataciones | Muy alta | Proveedores del Estado (con análisis por habitante) | Adjudicaciones, lugares de entrega, contratos | SIAFyC y Oficina Provincial de Contrataciones |
| Ambiente y riesgos | Complementaria | Áreas protegidas, bosques nativos, glaciares, sismos, fallas, alertas del SMN | Incendios, zonas inundables | Servicio Provincial de Manejo del Fuego; Instituto Provincial del Agua |
