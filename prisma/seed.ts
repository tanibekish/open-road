/**
 * Open Road · Uralsk — idempotent import of real road data from OpenStreetMap.
 *
 *   npm run seed               — import (skipped if RoadSegment already has data)
 *   npm run seed -- --force    — full graph re-initialization (deletes user ratings too!)
 *   npm run seed -- --offline  — skip Overpass and load local snapshot prisma/data/uralsk-roads.json
 *   npm run osm:snapshot       — fetch fresh Overpass data and update the local snapshot (no DB)
 *
 * Data © OpenStreetMap contributors, ODbL 1.0.
 */
import { PrismaClient } from "@prisma/client";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { haversineMeters, round6, type LngLat } from "../src/lib/geo";
import { scoreToTier, type QualityTier } from "../src/lib/quality";

// ─── Configuration ───────────────────────────────────────────────────────────

/** Uralsk bounding box: south, west, north, east */
const BBOX = { south: 51.175, west: 51.295, north: 51.275, east: 51.455 } as const;
const HIGHWAY_REGEX = "^(trunk|primary|secondary|tertiary|unclassified)(_link)?$";
const OVERPASS_MIRRORS = [
  ...(process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : []),
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const OVERPASS_TIMEOUT_MS = Number(process.env.OVERPASS_TIMEOUT_MS ?? 120_000);
const USER_AGENT = "OpenRoad/1.0 (+https://open-road.online; road quality map of Uralsk)";
const FALLBACK_FILE = path.resolve(process.cwd(), process.env.OSM_FALLBACK_FILE ?? "prisma/data/uralsk-roads.json");
const SEED_LOCK_KEY = 7_420_051; // arbitrary pg_advisory_xact_lock key (standard PostgreSQL function)
const CHUNK = 1000;

const args = new Set(process.argv.slice(2));
const FORCE = args.has("--force");
const OFFLINE = args.has("--offline");
const SNAPSHOT = args.has("--snapshot");

// ─── Types ───────────────────────────────────────────────────────────────────

interface OsmWay {
  id: string;
  highway: string;
  name: string | null;
  /** 1 — node order, -1 — reverse, 0 — bidirectional */
  oneway: -1 | 0 | 1;
  nodes: string[];
}
export interface OsmData {
  /** node id → [lat, lng] */
  nodes: Map<string, [number, number]>;
  ways: OsmWay[];
  source: string;
}
interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}
/** Compact local snapshot format (committed to the repository) */
interface SnapshotFile {
  version: 1;
  source: string;
  license: string;
  generatedAt: string;
  bbox: [number, number, number, number];
  nodes: Record<string, [number, number]>;
  ways: [id: string, highway: string, name: string | null, oneway: -1 | 0 | 1, nodes: string[]][];
}
export interface SegmentRow {
  id: string;
  osmWayId: string;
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

// ─── Load OSM Data ───────────────────────────────────────────────────────────

function buildOverpassQuery(): string {
  const { south, west, north, east } = BBOX;
  return `[out:json][timeout:90];
way["highway"~"${HIGHWAY_REGEX}"](${south},${west},${north},${east});
(._;>;);
out body;`;
}

async function fetchOverpass(): Promise<OsmData> {
  const body = new URLSearchParams({ data: buildOverpassQuery() });
  const errors: string[] = [];

  for (const url of OVERPASS_MIRRORS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
    const started = Date.now();
    try {
      console.log(`→ Overpass: ${url} (timeout ${Math.round(OVERPASS_TIMEOUT_MS / 1000)}s)…`);
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
        body,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const json = (await res.json()) as { elements?: OverpassElement[]; remark?: string };
      if (!Array.isArray(json.elements) || json.elements.length === 0) {
        throw new Error(`empty response${json.remark ? `: ${json.remark}` : ""}`);
      }
      const data = parseOverpass(json.elements, url);
      console.log(`  ✓ ${data.ways.length} ways, ${data.nodes.size} nodes in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      return data;
    } catch (err) {
      const reason = controller.signal.aborted ? "timeout" : err instanceof Error ? err.message : String(err);
      console.warn(`  ✗ ${url}: ${reason}`);
      errors.push(`${url}: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`All Overpass mirrors are unavailable:\n  - ${errors.join("\n  - ")}`);
}

function parseOneway(tags: Record<string, string>): -1 | 0 | 1 {
  const v = (tags.oneway ?? "").toLowerCase();
  if (v === "yes" || v === "true" || v === "1") return 1;
  if (v === "-1" || v === "reverse") return -1;
  if (v === "no" || v === "false" || v === "0") return 0;
  if (tags.junction === "roundabout" || tags.junction === "circular") return 1;
  return 0;
}

function parseOverpass(elements: OverpassElement[], source: string): OsmData {
  const nodes = new Map<string, [number, number]>();
  const ways: OsmWay[] = [];
  for (const el of elements) {
    if (el.type === "node" && typeof el.lat === "number" && typeof el.lon === "number") {
      nodes.set(String(el.id), [round6(el.lat), round6(el.lon)]);
    }
  }
  for (const el of elements) {
    if (el.type !== "way" || !el.nodes || !el.tags?.highway) continue;
    const tags = el.tags;
    const name = tags["name:ru"] || tags.name || (tags.ref ? `Route ${tags.ref}` : null);
    ways.push({
      id: String(el.id),
      highway: tags.highway,
      name: name ? name.trim() : null,
      oneway: parseOneway(tags),
      nodes: el.nodes.map(String),
    });
  }
  return { nodes, ways, source };
}

export function readSnapshot(file: string): OsmData {
  const raw = JSON.parse(readFileSync(file, "utf8")) as SnapshotFile;
  if (raw.version !== 1 || !raw.nodes || !Array.isArray(raw.ways)) {
    throw new Error(`Invalid snapshot format: ${file}`);
  }
  const nodes = new Map<string, [number, number]>(Object.entries(raw.nodes));
  const ways: OsmWay[] = raw.ways.map(([id, highway, name, oneway, wayNodes]) => ({ id, highway, name, oneway, nodes: wayNodes }));
  return { nodes, ways, source: `local snapshot ${path.basename(file)} from ${raw.generatedAt}` };
}

function writeSnapshot(data: OsmData, file: string): void {
  const used = new Set<string>();
  for (const w of data.ways) for (const n of w.nodes) used.add(n);
  const nodes: Record<string, [number, number]> = {};
  for (const id of used) {
    const c = data.nodes.get(id);
    if (c) nodes[id] = c;
  }
  const snapshot: SnapshotFile = {
    version: 1,
    source: "OpenStreetMap via Overpass API",
    license: "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)",
    generatedAt: new Date().toISOString(),
    bbox: [BBOX.south, BBOX.west, BBOX.north, BBOX.east],
    nodes,
    ways: data.ways.map((w) => [w.id, w.highway, w.name, w.oneway, w.nodes]),
  };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(snapshot));
  console.log(`✓ Snapshot saved: ${file} (${data.ways.length} ways, ${Object.keys(nodes).length} nodes)`);
}

// ─── Deterministic Demo Quality Distribution ─────────────────────────────────

/** 32-bit FNV-1a → [0, 1). Same osmWayId always produces the same baseline score. */
function hashUnit(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // final mix (murmur3 fmix32) for uniformity
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

type Band = { weight: number; min: number; max: number };

const MAIN_AVENUES = /назарбаев|абулхаир|әбілқайыр|абилкайыр|сырым|датов|евразия|достык|достық/i;

function qualityBands(highway: string, name: string | null): Band[] {
  const base = highway.replace(/_link$/, "");
  if (name && MAIN_AVENUES.test(name) && (base === "trunk" || base === "primary" || base === "secondary")) {
    return [
      { weight: 0.85, min: 90, max: 98 },
      { weight: 0.15, min: 78, max: 88 },
    ];
  }
  switch (base) {
    case "trunk":
    case "primary":
      return [
        { weight: 0.72, min: 90, max: 98 },
        { weight: 0.28, min: 75, max: 88 },
      ];
    case "secondary":
      return [
        { weight: 0.62, min: 72, max: 88 },
        { weight: 0.38, min: 55, max: 68 },
      ];
    case "tertiary":
      return [
        { weight: 0.42, min: 70, max: 86 },
        { weight: 0.36, min: 50, max: 68 },
        { weight: 0.22, min: 28, max: 49 },
      ];
    default: // unclassified
      return [
        { weight: 0.52, min: 50, max: 55 },
        { weight: 0.48, min: 25, max: 49 },
      ];
  }
}

const SURFACE_NOTES: Record<QualityTier, string[]> = {
  EXCELLENT: ["Fresh asphalt", "Smooth surface", "Fresh lane markings", "Recently resurfaced"],
  GOOD: ["Minor cracks", "Occasional patches", "Light rutting", "Sunken manholes"],
  POOR: ["Heavy rutting", "Potholes near intersection", "Heavily patched", "Broken road edges"],
  CRITICAL: ["Deep potholes", "Unpaved / dirt road", "Severely broken asphalt", "Potholes and standing water after rain"],
};

function assignQuality(way: OsmWay, segmentId: string) {
  const bands = qualityBands(way.highway, way.name);
  const r = hashUnit(`${way.id}:tier`);
  let acc = 0;
  let band = bands[bands.length - 1];
  for (const b of bands) {
    acc += b.weight;
    if (r < acc) {
      band = b;
      break;
    }
  }
  const wayScore = band.min + Math.floor(hashUnit(`${way.id}:score`) * (band.max - band.min + 1));
  const jitter = Math.round((hashUnit(`${segmentId}:jitter`) - 0.5) * 4); // ±2 between intersections
  const qualityScore = Math.max(band.min, Math.min(band.max, wayScore + jitter));
  const qualityTier = scoreToTier(qualityScore);
  const notes = SURFACE_NOTES[qualityTier];
  const noteRoll = hashUnit(`${segmentId}:note`);
  const surfaceNote = noteRoll < 0.7 ? notes[Math.floor(noteRoll * 10) % notes.length] : null;
  return { qualityScore, qualityTier, surfaceNote };
}

// ─── Split OSM ways into graph edges between intersections ───────────────────

export function buildGraph(data: OsmData) {
  // Count how many times each node appears across all ways (a repeat inside one way is also an intersection)
  const useCount = new Map<string, number>();
  const ways = data.ways
    .map((w) => ({ ...w, nodes: w.nodes.filter((n) => data.nodes.has(n)) }))
    .filter((w) => w.nodes.length >= 2);
  for (const w of ways) for (const n of w.nodes) useCount.set(n, (useCount.get(n) ?? 0) + 1);

  const segments: SegmentRow[] = [];
  const graphNodes = new Map<string, { id: string; lat: number; lng: number }>();
  const addNode = (id: string) => {
    if (!graphNodes.has(id)) {
      const [lat, lng] = data.nodes.get(id)!;
      graphNodes.set(id, { id, lat, lng });
    }
  };

  for (const way of ways) {
    // oneway=-1: reverse node list so startNode → endNode always matches traffic direction
    const nodeIds = way.oneway === -1 ? [...way.nodes].reverse() : way.nodes;
    const highwayType = way.highway.replace(/_link$/, "");
    let startIdx = 0;
    let segIndex = 0;

    for (let i = 1; i < nodeIds.length; i++) {
      const isLast = i === nodeIds.length - 1;
      if (!isLast && (useCount.get(nodeIds[i]) ?? 0) < 2) continue;

      const slice = nodeIds.slice(startIdx, i + 1);
      startIdx = i;
      const coordinates: LngLat[] = [];
      for (const id of slice) {
        const [lat, lng] = data.nodes.get(id)!;
        const prev = coordinates[coordinates.length - 1];
        if (!prev || prev[0] !== lng || prev[1] !== lat) coordinates.push([lng, lat]);
      }
      if (coordinates.length < 2) continue;

      let lengthMeters = 0;
      for (let k = 1; k < coordinates.length; k++) {
        lengthMeters += haversineMeters(coordinates[k - 1][0], coordinates[k - 1][1], coordinates[k][0], coordinates[k][1]);
      }
      if (lengthMeters < 0.5) continue;

      const id = `${way.id}-${segIndex++}`;
      const startNodeId = slice[0];
      const endNodeId = slice[slice.length - 1];
      addNode(startNodeId);
      addNode(endNodeId);
      segments.push({
        id,
        osmWayId: way.id,
        name: way.name ?? "Unnamed segment",
        highwayType,
        startNodeId,
        endNodeId,
        oneway: way.oneway !== 0,
        lengthMeters: Math.round(lengthMeters * 10) / 10,
        coordinates,
        ...assignQuality(way, id),
      });
    }
  }
  return { segments, nodes: [...graphNodes.values()] };
}

// ─── Write to PostgreSQL ─────────────────────────────────────────────────────

async function loadOsmData(): Promise<OsmData> {
  if (!OFFLINE) {
    try {
      return await fetchOverpass();
    } catch (err) {
      console.warn(`\n⚠ ${err instanceof Error ? err.message : err}`);
      console.warn("  Falling back to the bundled local Uralsk road snapshot…");
    }
  }
  if (!existsSync(FALLBACK_FILE)) {
    throw new Error(
      `Overpass API is unavailable and local snapshot was not found (${FALLBACK_FILE}).\n` +
        "  Check your internet connection and retry:\n" +
        "    docker compose exec app npm run seed      (in Docker)\n" +
        "    npm run seed                              (local)",
    );
  }
  const data = readSnapshot(FALLBACK_FILE);
  console.log(`✓ Loaded ${data.source}: ${data.ways.length} ways, ${data.nodes.size} nodes`);
  return data;
}

async function main() {
  console.log("Open Road · importing Uralsk roads from OpenStreetMap");
  console.log(`  bbox: ${BBOX.south}, ${BBOX.west}, ${BBOX.north}, ${BBOX.east}`);

  if (SNAPSHOT) {
    writeSnapshot(await fetchOverpass(), FALLBACK_FILE);
    return;
  }

  const prisma = new PrismaClient();
  try {
    const existing = await prisma.roadSegment.count();
    if (existing > 0 && !FORCE) {
      console.log(`✓ Database already contains ${existing} segments — skipping import (idempotent mode).`);
      console.log("  To force re-initialization: npm run seed -- --force (deletes user ratings too)");
      return;
    }

    const data = await loadOsmData();
    const { segments, nodes } = buildGraph(data);
    if (segments.length === 0) throw new Error("No segments remained after splitting — check the source data.");

    const tierStats = segments.reduce<Record<string, number>>((acc, s) => {
      acc[s.qualityTier] = (acc[s.qualityTier] ?? 0) + 1;
      return acc;
    }, {});
    console.log(`→ Graph: ${nodes.length} intersection nodes, ${segments.length} segments`);
    console.log(`  Distribution: ${Object.entries(tierStats).map(([t, n]) => `${t}=${n}`).join(", ")}`);

    await prisma.$transaction(
      async (tx) => {
        // Guard against two seed processes running concurrently
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SEED_LOCK_KEY})`;
        if (FORCE) {
          await tx.roadReport.deleteMany();
          await tx.roadSegment.deleteMany();
          await tx.roadNode.deleteMany();
        } else if ((await tx.roadSegment.count()) > 0) {
          console.log("✓ Data already seeded by a parallel process — skipping.");
          return;
        }
        for (let i = 0; i < nodes.length; i += CHUNK) {
          await tx.roadNode.createMany({ data: nodes.slice(i, i + CHUNK), skipDuplicates: true });
        }
        for (let i = 0; i < segments.length; i += CHUNK) {
          await tx.roadSegment.createMany({ data: segments.slice(i, i + CHUNK), skipDuplicates: true });
        }
      },
      { timeout: 180_000, maxWait: 15_000 },
    );

    const total = await prisma.roadSegment.count();
    console.log(`✓ Done: ${total} segments in database. Source: ${data.source}`);
  } finally {
    await prisma.$disconnect();
  }
}

// Execute only when run as a script (tsx / bundled dist/seed.cjs); importing as a module has no side effects.
if (require.main === module) {
  main().catch((err) => {
    console.error(`\n✗ Seeding error: ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  });
}
