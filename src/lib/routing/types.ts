import type { LngLat } from "../geo";
import type { QualityTier } from "../quality";

export type RouteMode = "green_only" | "good_and_above" | "shortest";
export const ROUTE_MODES: readonly RouteMode[] = ["good_and_above", "green_only", "shortest"];

export interface SegmentRecord {
  id: string;
  name: string;
  highwayType: string;
  startNodeId: string;
  endNodeId: string;
  oneway: boolean;
  lengthMeters: number;
  coordinates: LngLat[];
  qualityScore: number;
  qualityTier: QualityTier;
  surfaceNote: string | null;
}

export interface NodeRecord {
  id: string;
  lat: number;
  lng: number;
}

export interface RouteSegmentOut {
  id: string;
  name: string;
  highwayType: string;
  qualityScore: number;
  qualityTier: QualityTier;
  lengthMeters: number;
  surfaceNote: string | null;
  /** Geometry ordered in the direction of travel */
  coordinates: LngLat[];
}

export interface TierBreakdownItem {
  meters: number;
  percent: number;
}

export interface RouteSummary {
  mode: RouteMode;
  strict: boolean;
  distanceMeters: number;
  distanceKm: number;
  durationMin: number;
  /** Length-weighted average score (%) */
  avgQuality: number;
  breakdown: Record<QualityTier, TierBreakdownItem>;
  /** Had to traverse tiers disallowed by the selected mode (usually approaching Point A/B) */
  usedFallbackBadRoads: boolean;
  fallbackMeters: number;
  fallbackNote: string | null;
  segmentsCount: number;
}

export interface RouteComparison {
  shortestDistanceKm: number;
  extraKm: number;
  extraPercent: number;
  shortestAvgQuality: number;
  qualityGain: number;
  /** POOR + CRITICAL distance on the shortest path (m) */
  shortestBadMeters: number;
  routeBadMeters: number;
  badAvoidedMeters: number;
  sameAsShortest: boolean;
}

export interface SnapInfo {
  nodeId: string;
  lngLat: LngLat;
  distanceMeters: number;
}

export interface RouteSuccess {
  ok: true;
  route: GeoJSON.Feature<GeoJSON.LineString, { mode: RouteMode; distanceMeters: number; avgQuality: number }>;
  segments: RouteSegmentOut[];
  summary: RouteSummary;
  comparison: RouteComparison | null;
  snapped: { start: SnapInfo; end: SnapInfo };
  computeMs: number;
}

export interface RouteFailure {
  ok: false;
  status: number;
  code: "NO_GRAPH" | "NO_ROUTE" | "NO_STRICT_ROUTE" | "SAME_POINT" | "TOO_FAR";
  message: string;
  suggestion?: string;
}

export type RouteResult = RouteSuccess | RouteFailure;
