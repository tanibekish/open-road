/**
 * Open Road quality scale (shared across server, client, and seeding).
 * Does not import @prisma/client so it can be safely bundled for the browser.
 */

export const QUALITY_TIERS = ["EXCELLENT", "GOOD", "POOR", "CRITICAL"] as const;
export type QualityTier = (typeof QUALITY_TIERS)[number];

export interface TierMeta {
  tier: QualityTier;
  color: string;
  label: string;
  short: string;
  range: string;
  min: number;
  max: number;
}

export const TIER_META: Record<QualityTier, TierMeta> = {
  EXCELLENT: { tier: "EXCELLENT", color: "#16a34a", label: "Excellent road", short: "Green", range: "90–100%", min: 90, max: 100 },
  GOOD: { tier: "GOOD", color: "#eab308", label: "Good road", short: "Yellow", range: "70–89%", min: 70, max: 89 },
  POOR: { tier: "POOR", color: "#dc2626", label: "Poor road", short: "Red", range: "50–69%", min: 50, max: 69 },
  CRITICAL: { tier: "CRITICAL", color: "#27272a", label: "Critical / Potholes / Unpaved", short: "Black", range: "<50%", min: 0, max: 49 },
};

export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function scoreToTier(score: number): QualityTier {
  const s = clampScore(score);
  if (s >= 90) return "EXCELLENT";
  if (s >= 70) return "GOOD";
  if (s >= 50) return "POOR";
  return "CRITICAL";
}

export function isQualityTier(value: unknown): value is QualityTier {
  return typeof value === "string" && (QUALITY_TIERS as readonly string[]).includes(value);
}

/** Parse `?tiers=EXCELLENT,GOOD` — unknown values are ignored. */
export function parseTiers(raw: string | null | undefined): QualityTier[] | null {
  if (!raw) return null;
  const tiers = raw
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .filter(isQualityTier);
  return tiers.length ? Array.from(new Set(tiers)) : [];
}

export const HIGHWAY_LABELS: Record<string, string> = {
  trunk: "Highway",
  primary: "Primary road",
  secondary: "Secondary road",
  tertiary: "Local road",
  unclassified: "Minor road",
};

export function highwayLabel(type: string): string {
  return HIGHWAY_LABELS[type] ?? type;
}
