import type { Metadata, Viewport } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://open-road.online"),
  title: "Open Road · Uralsk — Road Quality Map & Smooth Routing",
  description:
    "Interactive road quality map of Uralsk and suspension-friendly routing to avoid potholes and rough roads. Rate streets and plan smoother routes.",
  applicationName: "Open Road",
  openGraph: {
    title: "Open Road · Uralsk",
    description: "Road quality map and suspension-friendly routing for Uralsk",
    url: "/",
    siteName: "Open Road",
    locale: "en_US",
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
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}
