import type { Metadata } from "next";
import localFont from "next/font/local";
import { Rubik } from "next/font/google";
import "./globals.css";

// Tipografías de la identidad del Gobierno del Chubut: Public Sans para la interfaz, Rubik para el logotipo
const publicSans = localFont({
  src: [
    { path: "../fonts/PublicSans-Regular.woff2", weight: "400" },
    { path: "../fonts/PublicSans-Medium.woff2", weight: "500" },
    { path: "../fonts/PublicSans-SemiBold.woff2", weight: "600" },
    { path: "../fonts/PublicSans-Bold.woff2", weight: "700" },
  ],
  variable: "--font-public-sans",
  display: "swap",
});

const rubik = Rubik({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-rubik", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Nodo IDE Economía Chubut", template: "%s · Nodo IDE Economía Chubut" },
  description:
    "Nodo de Infraestructura de Datos Espaciales del Ministerio de Economía de la Provincia del Chubut.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // Solo tema claro, como los sitios del Gobierno del Chubut
    <html lang="es" className={`${publicSans.variable} ${rubik.variable}`}>
      <body>{children}</body>
    </html>
  );
}
