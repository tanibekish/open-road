import { NextResponse, type NextRequest } from "next/server";
import { parseTiers } from "@/lib/quality";
import { roadsGeoJson } from "@/lib/roads";
import { getRoadGraph } from "@/lib/routing/graph-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/roads?tiers=EXCELLENT,GOOD,POOR,CRITICAL — GeoJSON FeatureCollection of road segments */
export async function GET(req: NextRequest) {
  const tiers = parseTiers(req.nextUrl.searchParams.get("tiers"));
  try {
    const graph = await getRoadGraph();
    const body = tiers && tiers.length === 0 ? '{"type":"FeatureCollection","features":[]}' : roadsGeoJson(graph, tiers);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "application/geo+json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Segments-Version": graph.fingerprint,
      },
    });
  } catch (err) {
    console.error("[roads] error:", err);
    return NextResponse.json({ error: "DB_UNAVAILABLE", message: "Database unavailable" }, { status: 503 });
  }
}
