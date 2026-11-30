import { haversineMeters, round6, type LngLat } from "../geo";
import { QUALITY_TIERS, type QualityTier } from "../quality";
import { nearestNode, type RoadGraph } from "./graph";
import type { RouteComparison, RouteMode, RouteResult, RouteSegmentOut, RouteSummary, SnapInfo, TierBreakdownItem } from "./types";

/** Множители веса ребра: вес = lengthMeters × penalty(tier, mode) */
export const PENALTIES: Record<RouteMode, Record<QualityTier, number>> = {
  shortest: { EXCELLENT: 1, GOOD: 1, POOR: 1, CRITICAL: 1 },
  good_and_above: { EXCELLENT: 1, GOOD: 1.15, POOR: 15, CRITICAL: 50 },
  green_only: { EXCELLENT: 1, GOOD: 8, POOR: 30, CRITICAL: 100 },
};

/** Категории, которые режим считает «нормальными»; остальные — объезжаемые/запрещённые в strict */
export const ALLOWED_TIERS: Record<RouteMode, ReadonlySet<QualityTier>> = {
  shortest: new Set(QUALITY_TIERS),
  good_and_above: new Set<QualityTier>(["EXCELLENT", "GOOD"]),
  green_only: new Set<QualityTier>(["EXCELLENT"]),
};

/** Средняя скорость по городу для оценки времени, км/ч */
const SPEED_KMH: Record<QualityTier, number> = { EXCELLENT: 45, GOOD: 40, POOR: 25, CRITICAL: 15 };
/** Максимальное расстояние от клика до ближайшего перекрёстка графа */
const MAX_SNAP_METERS = 3000;
/** Участок считается «подъездом», если лежит в пределах этой дистанции от А или Б */
const APPROACH_METERS = 800;

interface PathResult {
  edges: number[]; // индексы в adj*
  cost: number;
}

/** Двоичная min-куча на параллельных массивах (без аллокаций объектов на каждый шаг) */
class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, val: number) {
    const keys = this.keys;
    const vals = this.vals;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }
  pop(): number {
    const keys = this.keys;
    const vals = this.vals;
    const top = vals[0];
    const lastK = keys.pop()!;
    const lastV = vals.pop()!;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lastK) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = lastK;
      vals[i] = lastV;
    }
    return top;
  }
}

/**
 * A* по ориентированному графу. Эвристика — расстояние по прямой: все множители ≥ 1,
 * а длина сегмента ≥ хорды между его концами, поэтому эвристика допустима и путь оптимален.
 */
function astar(graph: RoadGraph, src: number, dst: number, mode: RouteMode, allowed: ReadonlySet<QualityTier> | null): PathResult | null {
  const n = graph.nodeIds.length;
  const g = new Float64Array(n).fill(Infinity);
  const prevEdge = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const penalties = PENALTIES[mode];
  const tLng = graph.lng[dst];
  const tLat = graph.lat[dst];
  const h = (v: number) => haversineMeters(graph.lng[v], graph.lat[v], tLng, tLat);

  const heap = new MinHeap();
  g[src] = 0;
  heap.push(h(src), src);

  while (heap.size) {
    const v = heap.pop();
    if (closed[v]) continue;
    if (v === dst) break;
    closed[v] = 1;
    for (let k = graph.adjStart[v]; k < graph.adjStart[v + 1]; k++) {
      const w = graph.adjTo[k];
      if (closed[w]) continue;
      const seg = graph.segments[graph.adjSeg[k]];
      if (allowed && !allowed.has(seg.qualityTier)) continue;
      const cost = g[v] + seg.lengthMeters * penalties[seg.qualityTier];
      if (cost < g[w]) {
        g[w] = cost;
        prevEdge[w] = k;
        heap.push(cost + h(w), w);
      }
    }
  }

  if (!Number.isFinite(g[dst])) return null;
  const edges: number[] = [];
  let cur = dst;
  while (cur !== src) {
    const k = prevEdge[cur];
    edges.push(k);
    // источник ребра k: узел, в чьём диапазоне adjStart лежит k
    cur = edgeSource(graph, k);
  }
  edges.reverse();
  return { edges, cost: g[dst] };
}

function edgeSource(graph: RoadGraph, k: number): number {
  const seg = graph.segments[graph.adjSeg[k]];
  return graph.adjReverse[k] ? seg.to : seg.from;
}

interface PathStats {
  segments: RouteSegmentOut[];
  coordinates: LngLat[];
  distanceMeters: number;
  avgQuality: number;
  breakdown: Record<QualityTier, TierBreakdownItem>;
  badMeters: number;
  durationMin: number;
  edgeKey: string;
}

function describePath(graph: RoadGraph, path: PathResult): PathStats {
  const segments: RouteSegmentOut[] = [];
  const coordinates: LngLat[] = [];
  const meters: Record<QualityTier, number> = { EXCELLENT: 0, GOOD: 0, POOR: 0, CRITICAL: 0 };
  let distance = 0;
  let weightedScore = 0;
  let hours = 0;

  for (const k of path.edges) {
    const seg = graph.segments[graph.adjSeg[k]];
    const coords = graph.adjReverse[k] ? [...seg.coordinates].reverse() : seg.coordinates;
    coordinates.push(...(coordinates.length ? coords.slice(1) : coords));
    segments.push({
      id: seg.id,
      name: seg.name,
      highwayType: seg.highwayType,
      qualityScore: seg.qualityScore,
      qualityTier: seg.qualityTier,
      lengthMeters: seg.lengthMeters,
      surfaceNote: seg.surfaceNote,
      coordinates: coords,
    });
    distance += seg.lengthMeters;
    weightedScore += seg.qualityScore * seg.lengthMeters;
    meters[seg.qualityTier] += seg.lengthMeters;
    hours += seg.lengthMeters / 1000 / SPEED_KMH[seg.qualityTier];
  }

  const breakdown = {} as Record<QualityTier, TierBreakdownItem>;
  for (const t of QUALITY_TIERS) {
    breakdown[t] = {
      meters: Math.round(meters[t]),
      percent: distance > 0 ? Math.round((meters[t] / distance) * 1000) / 10 : 0,
    };
  }

  return {
    segments,
    coordinates,
    distanceMeters: Math.round(distance),
    avgQuality: distance > 0 ? Math.round(weightedScore / distance) : 0,
    breakdown,
    badMeters: Math.round(meters.POOR + meters.CRITICAL),
    durationMin: Math.max(1, Math.round(hours * 60)),
    edgeKey: path.edges.map((k) => graph.adjSeg[k]).join(","),
  };
}

function fallbackInfo(stats: PathStats, mode: RouteMode): { meters: number; note: string | null } {
  if (mode === "shortest") return { meters: 0, note: null };
  const allowed = ALLOWED_TIERS[mode];
  let fallback = 0;
  let nearEnds = 0;
  let pos = 0;
  const total = stats.distanceMeters;
  for (const s of stats.segments) {
    const startPos = pos;
    pos += s.lengthMeters;
    if (allowed.has(s.qualityTier)) continue;
    fallback += s.lengthMeters;
    if (startPos <= APPROACH_METERS || pos >= total - APPROACH_METERS) nearEnds += s.lengthMeters;
  }
  if (fallback < 1) return { meters: 0, note: null };
  const m = Math.round(fallback);
  const what = mode === "green_only" ? "не-зелёным" : "плохим (красным/чёрным)";
  const note =
    nearEnds >= fallback * 0.6
      ? `Пришлось проехать ${m} м по ${what} участкам на подъезде к точке А/Б — объезда нет.`
      : `Маршрут включает ${m} м по ${what} участкам: полностью объехать их не удалось.`;
  return { meters: m, note };
}

export interface PlanRequest {
  start: LngLat;
  end: LngLat;
  mode: RouteMode;
  strict?: boolean;
}

export function planRoute(graph: RoadGraph, req: PlanRequest): RouteResult {
  const t0 = performance.now();
  if (graph.nodeIds.length === 0 || graph.segments.length === 0) {
    return {
      ok: false,
      status: 503,
      code: "NO_GRAPH",
      message: "Граф дорог пуст. Загрузите дороги Уральска: docker compose exec app npm run seed",
    };
  }

  const strict = Boolean(req.strict) && req.mode !== "shortest";
  const allowed = strict ? ALLOWED_TIERS[req.mode] : null;

  // В strict-режиме привязываемся только к узлам, у которых есть разрешённые рёбра
  let accept: ((v: number) => boolean) | undefined;
  if (allowed) {
    const ok = new Uint8Array(graph.nodeIds.length);
    for (const s of graph.segments) {
      if (allowed.has(s.qualityTier)) {
        ok[s.from] = 1;
        ok[s.to] = 1;
      }
    }
    accept = (v) => ok[v] === 1;
  }

  const a = nearestNode(graph, req.start, accept);
  const b = nearestNode(graph, req.end, accept);
  if (!a || !b) {
    return { ok: false, status: 404, code: "NO_ROUTE", message: "Не удалось найти дороги рядом с выбранными точками." };
  }
  if (a.distanceMeters > MAX_SNAP_METERS || b.distanceMeters > MAX_SNAP_METERS) {
    return {
      ok: false,
      status: 422,
      code: "TOO_FAR",
      message: "Точка слишком далеко от дорог Уральска (более 3 км). Выберите точку в пределах города.",
    };
  }
  if (a.index === b.index) {
    return { ok: false, status: 422, code: "SAME_POINT", message: "Точки А и Б привязались к одному перекрёстку — выберите точки подальше друг от друга." };
  }

  const path = astar(graph, a.index, b.index, req.mode, allowed);
  if (!path) {
    if (strict) {
      return {
        ok: false,
        status: 404,
        code: "NO_STRICT_ROUTE",
        message:
          req.mode === "green_only"
            ? "Строгий маршрут только по зелёным дорогам не найден: между точками нет связной сети отличных дорог."
            : "Строгий маршрут без красных и чёрных дорог не найден: объезда нет.",
        suggestion: "Попробуйте мягкий объезд (strict: false) — он задействует плохие участки только там, где без них никак.",
      };
    }
    return { ok: false, status: 404, code: "NO_ROUTE", message: "Маршрут между точками не найден (с учётом односторонних улиц)." };
  }

  const stats = describePath(graph, path);
  const fb = fallbackInfo(stats, req.mode);

  let comparison: RouteComparison | null = null;
  if (req.mode !== "shortest") {
    const sp = astar(graph, a.index, b.index, "shortest", null);
    if (sp) {
      const s = describePath(graph, sp);
      const extra = stats.distanceMeters - s.distanceMeters;
      comparison = {
        shortestDistanceKm: round2(s.distanceMeters / 1000),
        extraKm: round2(extra / 1000),
        extraPercent: s.distanceMeters > 0 ? Math.round((extra / s.distanceMeters) * 100) : 0,
        shortestAvgQuality: s.avgQuality,
        qualityGain: stats.avgQuality - s.avgQuality,
        shortestBadMeters: s.badMeters,
        routeBadMeters: stats.badMeters,
        badAvoidedMeters: Math.max(0, s.badMeters - stats.badMeters),
        sameAsShortest: s.edgeKey === stats.edgeKey,
      };
    }
  }

  const summary: RouteSummary = {
    mode: req.mode,
    strict,
    distanceMeters: stats.distanceMeters,
    distanceKm: round2(stats.distanceMeters / 1000),
    durationMin: stats.durationMin,
    avgQuality: stats.avgQuality,
    breakdown: stats.breakdown,
    usedFallbackBadRoads: fb.meters > 0,
    fallbackMeters: fb.meters,
    fallbackNote: fb.note,
    segmentsCount: stats.segments.length,
  };

  const snap = (idx: number, distanceMeters: number): SnapInfo => ({
    nodeId: graph.nodeIds[idx],
    lngLat: [round6(graph.lng[idx]), round6(graph.lat[idx])],
    distanceMeters: Math.round(distanceMeters),
  });

  return {
    ok: true,
    route: {
      type: "Feature",
      properties: { mode: req.mode, distanceMeters: stats.distanceMeters, avgQuality: stats.avgQuality },
      geometry: { type: "LineString", coordinates: stats.coordinates },
    },
    segments: stats.segments,
    summary,
    comparison,
    snapped: { start: snap(a.index, a.distanceMeters), end: snap(b.index, b.distanceMeters) },
    computeMs: Math.round((performance.now() - t0) * 10) / 10,
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
