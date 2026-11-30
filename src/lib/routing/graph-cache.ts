import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import type { LngLat } from "../geo";
import { buildRoadGraph, type RoadGraph } from "./graph";

/**
 * In-memory graph cache.
 * - Explicitly invalidated after PATCH /api/roads/[id].
 * - Also verified via a table fingerprint (count + max(updatedAt)) — a cheap index aggregate,
 *   so the graph automatically rebuilds after `npm run seed` runs in a separate process.
 */
interface GraphCacheState {
  graph?: RoadGraph;
  pending?: { fingerprint: string; promise: Promise<RoadGraph> };
  generation: number;
}

const globalForGraph = globalThis as unknown as { __openRoadGraph?: GraphCacheState };
const state: GraphCacheState = (globalForGraph.__openRoadGraph ??= { generation: 0 });

async function readFingerprint(): Promise<string> {
  const agg = await prisma.roadSegment.aggregate({ _count: { _all: true }, _max: { updatedAt: true } });
  return `${agg._count._all}:${agg._max.updatedAt?.getTime() ?? 0}:${state.generation}`;
}

async function loadGraph(fingerprint: string): Promise<RoadGraph> {
  const started = Date.now();
  const [nodes, segments] = await Promise.all([
    prisma.roadNode.findMany({ select: { id: true, lat: true, lng: true } }),
    prisma.roadSegment.findMany({
      select: {
        id: true,
        name: true,
        highwayType: true,
        startNodeId: true,
        endNodeId: true,
        oneway: true,
        lengthMeters: true,
        coordinates: true,
        qualityScore: true,
        qualityTier: true,
        surfaceNote: true,
      },
      orderBy: { id: "asc" },
    }),
  ]);
  const graph = buildRoadGraph(
    nodes,
    segments.map((s) => ({ ...s, coordinates: toCoordinates(s.coordinates) })),
    fingerprint,
  );
  console.log(`[graph] built: ${graph.nodeIds.length} nodes, ${graph.segments.length} segments in ${Date.now() - started} ms`);
  return graph;
}

function toCoordinates(value: Prisma.JsonValue): LngLat[] {
  if (!Array.isArray(value)) return [];
  const out: LngLat[] = [];
  for (const p of value) {
    if (Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number") out.push([p[0], p[1]]);
  }
  return out;
}

export async function getRoadGraph(): Promise<RoadGraph> {
  const fingerprint = await readFingerprint();
  if (state.graph && state.graph.fingerprint === fingerprint) return state.graph;
  if (state.pending && state.pending.fingerprint === fingerprint) return state.pending.promise;

  const promise = loadGraph(fingerprint)
    .then((graph) => {
      state.graph = graph;
      return graph;
    })
    .finally(() => {
      if (state.pending?.promise === promise) state.pending = undefined;
    });
  state.pending = { fingerprint, promise };
  return promise;
}

/** Invalidate cache after road ratings change */
export function invalidateRoadGraph(): void {
  state.generation++;
  state.graph = undefined;
  state.pending = undefined;
}
