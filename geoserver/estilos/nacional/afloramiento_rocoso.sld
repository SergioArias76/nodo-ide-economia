<?xml version="1.0" encoding="UTF-8"?>
<!-- Escrito a mano (no lo genera scripts/generar-estilos-nacionales.mjs): el IGN publica la capa con el
     estilo por defecto de GeoServer. Relleno tenue del color de Geografía física con borde del mismo tono -->
<StyledLayerDescriptor version="1.0.0"
    xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>afloramiento_rocoso</Name>
    <UserStyle>
      <Title>Afloramiento rocoso</Title>
      <FeatureTypeStyle>
        <Rule>
          <Title>Afloramiento rocoso</Title>
          <PolygonSymbolizer>
            <Fill>
              <CssParameter name="fill">#b07a5a</CssParameter>
              <CssParameter name="fill-opacity">0.35</CssParameter>
            </Fill>
            <Stroke>
              <CssParameter name="stroke">#8a5a3c</CssParameter>
              <CssParameter name="stroke-width">0.6</CssParameter>
            </Stroke>
          </PolygonSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
