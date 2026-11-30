import { NextResponse, type NextRequest } from "next/server";
import { isValidLngLat } from "@/lib/geo";
import { getRoadGraph } from "@/lib/routing/graph-cache";
import { planRoute } from "@/lib/routing/planner";
import { ROUTE_MODES, type RouteMode } from "@/lib/routing/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/route
 * { start: [lng, lat], end: [lng, lat], mode: "green_only" | "good_and_above" | "shortest", strict?: boolean }
 */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "BAD_JSON", message: "Тело запроса должно быть JSON" }, { status: 400 });
  }

  const { start, end, mode = "good_and_above", strict = false } = (body ?? {}) as Record<string, unknown>;
  if (!isValidLngLat(start) || !isValidLngLat(end)) {
    return NextResponse.json(
      { error: "BAD_REQUEST", message: "Поля start и end должны быть массивами [lng, lat]" },
      { status: 400 },
    );
  }
  if (typeof mode !== "string" || !ROUTE_MODES.includes(mode as RouteMode)) {
    return NextResponse.json(
      { error: "BAD_REQUEST", message: `mode должен быть одним из: ${ROUTE_MODES.join(", ")}` },
      { status: 400 },
    );
  }
  if (typeof strict !== "boolean") {
    return NextResponse.json({ error: "BAD_REQUEST", message: "strict должен быть boolean" }, { status: 400 });
  }

  let graph;
  try {
    graph = await getRoadGraph();
  } catch (err) {
    console.error("[route] БД недоступна:", err);
    return NextResponse.json({ error: "DB_UNAVAILABLE", message: "База данных недоступна" }, { status: 503 });
  }

  const result = planRoute(graph, { start, end, mode: mode as RouteMode, strict });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.code, message: result.message, suggestion: result.suggestion },
      { status: result.status },
    );
  }
  const { ok: _ok, ...payload } = result;
  return NextResponse.json(payload);
}
