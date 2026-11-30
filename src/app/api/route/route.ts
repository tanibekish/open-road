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
    return NextResponse.json({ error: "BAD_JSON", message: "Request body must be valid JSON" }, { status: 400 });
  }

  const { start, end, mode = "good_and_above", strict = false } = (body ?? {}) as Record<string, unknown>;
  if (!isValidLngLat(start) || !isValidLngLat(end)) {
    return NextResponse.json(
      { error: "BAD_REQUEST", message: "start and end must be [lng, lat] coordinate arrays" },
      { status: 400 },
    );
  }
  if (typeof mode !== "string" || !ROUTE_MODES.includes(mode as RouteMode)) {
    return NextResponse.json(
      { error: "BAD_REQUEST", message: `mode must be one of: ${ROUTE_MODES.join(", ")}` },
      { status: 400 },
    );
  }
  if (typeof strict !== "boolean") {
    return NextResponse.json({ error: "BAD_REQUEST", message: "strict must be a boolean" }, { status: 400 });
  }

  let graph;
  try {
    graph = await getRoadGraph();
  } catch (err) {
    console.error("[route] Database unavailable:", err);
    return NextResponse.json({ error: "DB_UNAVAILABLE", message: "Database unavailable" }, { status: 503 });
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
