"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Accessibility, CirclePlus, CircleQuestionMark, Cog, Layers, Map as IconoMapa, PanelLeftClose } from "lucide-react";
import Buscador, { type Lugar } from "./Buscador";
import { BotonIcono, tarjeta } from "./ui";
import type { Panel } from "./tipos";

const PANELES = [
  { id: "capas", icono: Layers, etiqueta: "Capas" },
  { id: "base", icono: IconoMapa, etiqueta: "Mapa base" },
  { id: "agregar", icono: CirclePlus, etiqueta: "Agregar capas" },
  { id: "analisis", icono: Cog, etiqueta: "Análisis geográfico" },
  { id: "ayuda", icono: CircleQuestionMark, etiqueta: "Ayuda" },
  { id: "accesibilidad", icono: Accessibility, etiqueta: "Accesibilidad" },
] as const;

type Props = {
  panel: Panel | null;
  onPanel: (p: Panel | null) => void;
  onLugar: (l: Lugar) => void;
  reinicio?: number; // al cambiar, el buscador se vacía (Limpiar el visor)
  minimizado?: boolean; // en el celular el panel se oculta (sin desmontarse) mientras se dibuja en el mapa
  children: ReactNode;
};

export default function PanelLateral({ panel, onPanel, onLugar, reinicio, minimizado, children }: Props) {
  return (
    <div className="pointer-events-none absolute top-3 bottom-3 left-3 z-20 sm:bottom-16 flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2">
      <header className={`${tarjeta} pointer-events-auto relative z-10 flex flex-col gap-2.5 p-3`}>
        <Link href="/" className="flex items-center gap-2.5 self-start text-texto no-underline" title="Inicio del Nodo IDE Economía Chubut">
          {/* eslint-disable-next-line @next/next/no-img-element -- isotipo oficial en SVG */}
          <img src="/marca/isotipo.svg" alt="" className="-my-1.5 size-11 shrink-0" />
          {/* Firma oficial del Ministerio, como en la cabecera del sitio; el nombre del nodo va aparte */}
          <span className="font-marca leading-[1.1]">
            <span className="block text-[0.95rem] font-semibold">
              Ministerio de <br />
              Economía
            </span>
            <span className="block text-[0.7rem] font-semibold">Gobierno del Chubut</span>
          </span>
          <span className="ml-1 border-l border-borde pl-3 text-xs leading-tight font-semibold">
            Nodo IDE
            <span className="block font-normal text-tenue">Economía Chubut</span>
          </span>
        </Link>
        <Buscador key={reinicio} onElegir={onLugar} />
      </header>

      <div className="flex min-h-0 flex-1 items-start gap-2">
        <nav aria-label="Paneles" className={`${tarjeta} pointer-events-auto flex flex-col gap-1 p-1`}>
          {PANELES.map((p) => (
            <BotonIcono
              key={p.id}
              icono={p.icono}
              etiqueta={p.etiqueta}
              activo={panel === p.id}
              onClick={() => onPanel(panel === p.id ? null : p.id)}
            />
          ))}
          {panel && (
            <>
              <span className="mx-auto my-0.5 h-px w-6 bg-borde" aria-hidden />
              <BotonIcono icono={PanelLeftClose} etiqueta="Ocultar panel" onClick={() => onPanel(null)} />
            </>
          )}
        </nav>
        {/* Siempre montado (oculto sin panel): el análisis conserva lo elegido aunque se cierre el panel */}
        <section
          hidden={!panel}
          aria-label={PANELES.find((p) => p.id === panel)?.etiqueta}
          className={`${tarjeta} pointer-events-auto max-h-full min-w-0 flex-1 overflow-y-auto p-3 ${minimizado ? "max-sm:hidden" : ""}`}
        >
          {children}
        </section>
      </div>
    </div>
  );
}
