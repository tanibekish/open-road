import type { LngLat } from "./geo";

export interface RoutePreset {
  id: string;
  title: string;
  a: LngLat;
  b: LngLat;
}

/** Coordinates sourced from OpenStreetMap (Uralsk Train Station, City Center Mall, Old Airport, Zachagansk, Kirov Park). */
export const ROUTE_PRESETS: RoutePreset[] = [
  { id: "vokzal-city", title: "Train Station → City Center Mall", a: [51.36946, 51.22765], b: [51.38898, 51.22037] },
  { id: "airport-center", title: "Old Airport → Downtown", a: [51.41962, 51.24362], b: [51.38185, 51.21803] },
  { id: "zachagansk-kirov", title: "Zachagansk → Kirov Park", a: [51.30995, 51.18023], b: [51.34709, 51.21412] },
];

export const MAP_CENTER: LngLat = [51.3667, 51.2333];
export const MAP_ZOOM = 12.5;
export const MAP_STYLE_URL = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
