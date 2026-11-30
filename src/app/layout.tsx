import type { Metadata, Viewport } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://open-road.online"),
  title: "Open Road · Уральск — карта качества дорог",
  description:
    "Интерактивная карта качества дорог Уральска и бережные маршруты в объезд ям и разбитых участков. Оценивайте улицы и стройте маршрут, который сохранит подвеску.",
  applicationName: "Open Road",
  openGraph: {
    title: "Open Road · Уральск",
    description: "Карта качества дорог и бережная маршрутизация по Уральску",
    url: "/",
    siteName: "Open Road",
    locale: "ru_RU",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#16a34a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body className="font-sans">{children}</body>
    </html>
  );
}
