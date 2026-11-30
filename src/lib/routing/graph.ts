import { haversineMeters, type LngLat } from "../geo";
import type { NodeRecord, SegmentRecord } from "./types";

/**
 * Компактный ориентированный граф дорог в памяти процесса (CSR-списки смежности на typed arrays).
 * Для Уральска это ~3–5 тыс. узлов и ~5–8 тыс. рёбер — единицы мегабайт RAM.
 */
export interface GraphSegment extends SegmentRecord {
  from: number;
  to: number;
}

export interface RoadGraph {
  nodeIds: string[];
  lng: Float64Array;
  lat: Float64Array;
  segments: GraphSegment[];
  /** CSR: рёбра узла v — индексы [adjStart[v], adjStart[v+1]) */
  adjStart: Int32Array;
  adjTo: Int32Array;
  adjSeg: Int32Array;
  /** 1 — ребро проходится против направления геометрии сегмента */
  adjReverse: Uint8Array;
  /** 1 — узел в крупнейшей сильно связной компоненте (из него можно доехать куда угодно и обратно) */
  mainComponent: Uint8Array;
  segmentIndex: Map<string, number>;
  builtAt: number;
  fingerprint: string;
}

export function buildRoadGraph(nodes: NodeRecord[], segments: SegmentRecord[], fingerprint = ""): RoadGraph {
  const nodeIndex = new Map<string, number>();
  const nodeIds: string[] = [];
  const lngArr: number[] = [];
  const latArr: number[] = [];
  for (const n of nodes) {
    if (nodeIndex.has(n.id)) continue;
    nodeIndex.set(n.id, nodeIds.length);
    nodeIds.push(n.id);
    lngArr.push(n.lng);
    latArr.push(n.lat);
  }

  const graphSegments: GraphSegment[] = [];
  const segmentIndex = new Map<string, number>();
  for (const s of segments) {
    const from = nodeIndex.get(s.startNodeId);
    const to = nodeIndex.get(s.endNodeId);
    if (from === undefined || to === undefined) continue;
    segmentIndex.set(s.id, graphSegments.length);
    graphSegments.push({ ...s, from, to });
  }

  const n = nodeIds.length;
  const degree = new Int32Array(n + 1);
  for (const s of graphSegments) {
    if (s.from === s.to) continue; // петли бесполезны для маршрутизации
    degree[s.from]++;
    if (!s.oneway) degree[s.to]++;
  }
  const adjStart = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) adjStart[i + 1] = adjStart[i] + degree[i];
  const m = adjStart[n];
  const adjTo = new Int32Array(m);
  const adjSeg = new Int32Array(m);
  const adjReverse = new Uint8Array(m);
  const fill = adjStart.slice(0, n);
  graphSegments.forEach((s, si) => {
    if (s.from === s.to) return;
    let k = fill[s.from]++;
    adjTo[k] = s.to;
    adjSeg[k] = si;
    adjReverse[k] = 0;
    if (!s.oneway) {
      k = fill[s.to]++;
      adjTo[k] = s.from;
      adjSeg[k] = si;
      adjReverse[k] = 1;
    }
  });

  const mainComponent = largestStronglyConnected(n, adjStart, adjTo);

  return {
    nodeIds,
    lng: Float64Array.from(lngArr),
    lat: Float64Array.from(latArr),
    segments: graphSegments,
    adjStart,
    adjTo,
    adjSeg,
    adjReverse,
    mainComponent,
    segmentIndex,
    builtAt: Date.now(),
    fingerprint,
  };
}

/** Итеративный алгоритм Тарьяна; возвращает маску крупнейшей сильно связной компоненты. */
function largestStronglyConnected(n: number, adjStart: Int32Array, adjTo: Int32Array): Uint8Array {
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const ptr = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const comp = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  const callStack: number[] = [];
  const sizes: number[] = [];
  let idx = 0;

  for (let s = 0; s < n; s++) {
    if (index[s] !== -1) continue;
    index[s] = low[s] = idx++;
    ptr[s] = adjStart[s];
    stack.push(s);
    onStack[s] = 1;
    callStack.push(s);

    while (callStack.length) {
      const v = callStack[callStack.length - 1];
      if (ptr[v] < adjStart[v + 1]) {
        const w = adjTo[ptr[v]++];
        if (index[w] === -1) {
          index[w] = low[w] = idx++;
          ptr[w] = adjStart[w];
          stack.push(w);
          onStack[w] = 1;
          callStack.push(w);
        } else if (onStack[w]) {
          low[v] = Math.min(low[v], index[w]);
        }
      } else {
        callStack.pop();
        if (callStack.length) {
          const u = callStack[callStack.length - 1];
          low[u] = Math.min(low[u], low[v]);
        }
        if (low[v] === index[v]) {
          const c = sizes.length;
          let size = 0;
          let w: number;
          do {
            w = stack.pop()!;
            onStack[w] = 0;
            comp[w] = c;
            size++;
          } while (w !== v);
          sizes.push(size);
        }
      }
    }
  }

  let best = 0;
  for (let c = 1; c < sizes.length; c++) if (sizes[c] > sizes[best]) best = c;
  const mask = new Uint8Array(n);
  for (let v = 0; v < n; v++) if (comp[v] === best) mask[v] = 1;
  return mask;
}

/** Ближайший узел графа (линейный проход — для нескольких тысяч узлов это доли миллисекунды). */
export function nearestNode(graph: RoadGraph, point: LngLat, accept?: (v: number) => boolean): { index: number; distanceMeters: number } | null {
  const [lng, lat] = point;
  const kx = Math.cos((lat * Math.PI) / 180);
  let best = -1;
  let bestD = Infinity;
  for (let v = 0; v < graph.nodeIds.length; v++) {
    if (!graph.mainComponent[v]) continue;
    if (accept && !accept(v)) continue;
    const dx = (graph.lng[v] - lng) * kx;
    const dy = graph.lat[v] - lat;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  if (best < 0) return null;
  return { index: best, distanceMeters: haversineMeters(lng, lat, graph.lng[best], graph.lat[best]) };
}
