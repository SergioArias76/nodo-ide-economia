// Huecos de escala en los estilos (SLD) de otros organismos. El IGN los arma para los zooms enteros de su visor:
// "Edificio de salud" no tiene ninguna regla entre 1:70.000 y 1:100.000, y en el visor del nodo, que usa zooms
// intermedios, la capa quedaba encendida pero sin dibujar nada. Se estira cada regla hasta donde empieza la siguiente.
const REGLA = /<(?:\w+:)?Rule>[\s\S]*?<\/(?:\w+:)?Rule>/g;
const limite = (regla, cual) => Number(regla.match(new RegExp(`<(?:\\w+:)?${cual}ScaleDenominator>\\s*([\\d.eE+]+)`))?.[1] ?? NaN);

export function cerrarHuecos(sld) {
  const huecos = new Map();
  // Cada FeatureTypeStyle por separado: se dibujan uno encima del otro y no se completan entre sí
  const nuevo = sld.replace(/<(?:\w+:)?FeatureTypeStyle>[\s\S]*?<\/(?:\w+:)?FeatureTypeStyle>/g, (bloque) => {
    const reglas = [...bloque.matchAll(REGLA)].map((m) => ({ min: limite(m[0], "Min") || 0, max: limite(m[0], "Max") || Infinity }));
    return bloque.replace(REGLA, (regla) => {
      const max = limite(regla, "Max");
      if (!max || reglas.some((r) => r.min <= max && max < r.max)) return regla; // sin tope, o ya sigue otra regla
      const sigue = Math.min(...reglas.map((r) => r.min).filter((m) => m > max));
      // Un salto grande (más de 2,5 veces) es a propósito: de lejos no se quiere mostrar
      if (!isFinite(sigue) || sigue > max * 2.5) return regla;
      huecos.set(max, sigue);
      return regla.replace(/(<(?:\w+:)?MaxScaleDenominator>)[^<]*/, `$1${sigue}`);
    });
  });
  return { sld: nuevo, huecos: [...huecos] };
}
