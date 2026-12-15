#!/usr/bin/env node
// Genera los SLD de las capas de población (geoserver/estilos/poblacion_*.sld): coropletas por clases con
// el nombre del área. Las clases y colores son los mismos que muestra la leyenda del visor
// (portal/src/lib/config.ts, CLASES_DENSIDAD y CLASES_PROVEEDORES_10MIL): si se cambian, cambiar los dos.
//
// Uso: node scripts/generar-estilos-poblacion.mjs && bash scripts/publicar-geoserver.sh
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

const CAPAS = [
  {
    capa: "poblacion_departamento",
    titulo: "Población por departamento: habitantes por km²",
    atributo: "densidad",
    etiqueta: "departamento",
    escalaEtiquetas: 12_000_000,
    clases: [
      { hasta: 1, color: "#e3eff3", titulo: "Menos de 1" },
      { hasta: 5, color: "#a9cdd9", titulo: "De 1 a 5" },
      { hasta: 15, color: "#5894a7", titulo: "De 5 a 15" },
      { color: "#21708c", titulo: "15 o más" },
    ],
  },
  {
    capa: "poblacion_gobierno_local",
    titulo: "Proveedores cada 10.000 habitantes por gobierno local",
    atributo: "proveedores_10mil",
    etiqueta: "gobierno_local",
    escalaEtiquetas: 3_000_000,
    clases: [
      { hasta: 75, color: "#ffe5d9", titulo: "Menos de 75" },
      { hasta: 150, color: "#ffb48f", titulo: "De 75 a 150" },
      { hasta: 250, color: "#ff682c", titulo: "De 150 a 250" },
      { color: "#c7471a", titulo: "250 o más" },
    ],
  },
];

const prop = (a) => `<ogc:PropertyName>${a}</ogc:PropertyName>`;
const lit = (v) => `<ogc:Literal>${v}</ogc:Literal>`;

function filtro(atributo, desde, hasta) {
  const partes = [];
  if (desde != null) partes.push(`<ogc:PropertyIsGreaterThanOrEqualTo>${prop(atributo)}${lit(desde)}</ogc:PropertyIsGreaterThanOrEqualTo>`);
  if (hasta != null) partes.push(`<ogc:PropertyIsLessThan>${prop(atributo)}${lit(hasta)}</ogc:PropertyIsLessThan>`);
  return `<ogc:Filter>${partes.length > 1 ? `<ogc:And>${partes.join("")}</ogc:And>` : partes[0]}</ogc:Filter>`;
}

for (const c of CAPAS) {
  const reglas = c.clases.map((k, i) => {
    const desde = i === 0 ? null : c.clases[i - 1].hasta;
    return `        <Rule>
          <Title>${k.titulo}</Title>
          ${filtro(c.atributo, desde, k.hasta)}
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">${k.color}</CssParameter><CssParameter name="fill-opacity">0.75</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#ffffff</CssParameter><CssParameter name="stroke-width">1</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>`;
  });
  const sld = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generado por scripts/generar-estilos-poblacion.mjs: editar allá -->
<StyledLayerDescriptor version="1.0.0"
    xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>${c.capa}</Name>
    <UserStyle>
      <Title>${c.titulo}</Title>
      <FeatureTypeStyle>
${reglas.join("\n")}
        <Rule>
          <Title>Nombre</Title>
          <MaxScaleDenominator>${c.escalaEtiquetas}</MaxScaleDenominator>
          <TextSymbolizer>
            <Label>${prop(c.etiqueta)}</Label>
            <Font>
              <CssParameter name="font-family">SansSerif</CssParameter>
              <CssParameter name="font-size">11</CssParameter>
            </Font>
            <LabelPlacement><PointPlacement><AnchorPoint><AnchorPointX>0.5</AnchorPointX><AnchorPointY>0.5</AnchorPointY></AnchorPoint></PointPlacement></LabelPlacement>
            <Halo><Radius>1.5</Radius><Fill><CssParameter name="fill">#ffffff</CssParameter></Fill></Halo>
            <Fill><CssParameter name="fill">#2b2f33</CssParameter></Fill>
            <VendorOption name="maxDisplacement">40</VendorOption>
            <VendorOption name="goodnessOfFit">0.3</VendorOption>
          </TextSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
`;
  writeFileSync(`${RAIZ}geoserver/estilos/${c.capa}.sld`, sld);
  console.log(`geoserver/estilos/${c.capa}.sld`);
}
