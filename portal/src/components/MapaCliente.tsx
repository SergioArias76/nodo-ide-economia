"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";

const cargando = <p className="cargando m-0 p-4">Cargando visor…</p>;

// OpenLayers usa APIs del navegador: se carga solo en el cliente.
const Visor = dynamic(() => import("./visor/Visor"), { ssr: false, loading: () => cargando });

// Los parámetros salen del router y no de location: al llegar por un enlace del sitio, el visor se arma antes
// de que el navegador cambie la dirección, y leía los de la página anterior.
// Next conserva oculta la página al salir de ella y, al volver, la muestra como estaba: con una búsqueda
// nueva aparecía la anterior. Por eso cada vez que se vuelve a mostrar se arma de nuevo con lo que se pidió.
function VisorConParametros() {
  const parametros = useSearchParams().toString();
  const [apertura, setApertura] = useState({ numero: 0, parametros });
  const oculto = useRef(false);
  useEffect(() => {
    if (oculto.current) {
      oculto.current = false;
      setApertura((a) => ({ numero: a.numero + 1, parametros }));
    }
    return () => {
      oculto.current = true;
    };
    // Sin dependencias: el propio visor cambia los parámetros al mover el mapa y eso no lo reabre
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Visor key={apertura.numero} parametros={apertura.parametros} />;
}

export default function MapaCliente() {
  return (
    <Suspense fallback={cargando}>
      <VisorConParametros />
    </Suspense>
  );
}
