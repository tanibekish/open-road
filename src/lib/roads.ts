import type { QualityTier } from "./quality";
import type { RoadGraph } from "./routing/graph";
import type { SegmentRecord } from "./routing/types";

export interface RoadFeatureProperties {
  id: string;
  name: string;
  qualityScore: number;
  qualityTier: QualityTier;
  lengthMeters: number;
  surfaceNote: string | null;
  highwayType: string;
  oneway: boolean;
}

export type RoadFeature = GeoJSON.Feature<GeoJSON.LineString, RoadFeatureProperties>;
export type RoadFeatureCollection = GeoJSON.FeatureCollection<GeoJSON.LineString, RoadFeatureProperties>;

export function segmentToFeature(s: SegmentRecord): RoadFeature {
  return {
    type: "Feature",
    id: s.id,
    properties: {
      id: s.id,
      name: s.name,
      qualityScore: s.qualityScore,
      qualityTier: s.qualityTier,
      lengthMeters: Math.round(s.lengthMeters),
      surfaceNote: s.surfaceNote,
      highwayType: s.highwayType,
      oneway: s.oneway,
    },
    geometry: { type: "LineString", coordinates: s.coordinates },
  };
}

/** Сериализованный полный слой дорог кэшируется вместе с графом (пересобирается при смене отпечатка БД). */
const fullJsonCache = new WeakMap<RoadGraph, string>();

export function roadsGeoJson(graph: RoadGraph, tiers: QualityTier[] | null): string {
  if (!tiers) {
    const cached = fullJsonCache.get(graph);
    if (cached) return cached;
  }
  const allow = tiers ? new Set(tiers) : null;
  const features = graph.segments.filter((s) => !allow || allow.has(s.qualityTier)).map(segmentToFeature);
  const json = JSON.stringify({ type: "FeatureCollection", features } satisfies RoadFeatureCollection);
  if (!tiers) fullJsonCache.set(graph, json);
  return json;
}
