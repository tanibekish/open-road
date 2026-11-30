import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { clampScore, scoreToTier } from "@/lib/quality";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { invalidateRoadGraph } from "@/lib/routing/graph-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SEGMENT_SELECT = {
  id: true,
  name: true,
  highwayType: true,
  qualityScore: true,
  qualityTier: true,
  lengthMeters: true,
  surfaceNote: true,
  oneway: true,
  updatedAt: true,
} satisfies Prisma.RoadSegmentSelect;

/** GET /api/roads/[id] — segment details and recent ratings */
export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  try {
    const segment = await prisma.roadSegment.findUnique({
      where: { id },
      select: {
        ...SEGMENT_SELECT,
        reports: { select: { id: true, score: true, comment: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 5 },
        _count: { select: { reports: true } },
      },
    });
    if (!segment) return NextResponse.json({ error: "NOT_FOUND", message: "Road segment not found" }, { status: 404 });
    return NextResponse.json(segment);
  } catch (err) {
    console.error("[roads/:id] error:", err);
    return NextResponse.json({ error: "DB_UNAVAILABLE", message: "Database unavailable" }, { status: 503 });
  }
}

/**
 * PATCH /api/roads/[id] — { qualityScore: 0..100, surfaceNote?: string | null, comment?: string }
 * Updates rating, recalculates qualityTier, records a RoadReport, and invalidates the graph cache.
 */
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;

  const limit = rateLimit(`patch:${clientIp(req.headers)}`, 30, 10 * 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Too many ratings submitted in a row. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "BAD_JSON", message: "Request body must be valid JSON" }, { status: 400 });
  }

  const { qualityScore, surfaceNote, comment } = body ?? {};
  if (typeof qualityScore !== "number" || !Number.isFinite(qualityScore) || qualityScore < 0 || qualityScore > 100) {
    return NextResponse.json({ error: "BAD_REQUEST", message: "qualityScore must be a number between 0 and 100" }, { status: 400 });
  }
  if (surfaceNote !== undefined && surfaceNote !== null && (typeof surfaceNote !== "string" || surfaceNote.length > 200)) {
    return NextResponse.json({ error: "BAD_REQUEST", message: "surfaceNote must be a string up to 200 characters or null" }, { status: 400 });
  }
  if (comment !== undefined && comment !== null && (typeof comment !== "string" || comment.length > 500)) {
    return NextResponse.json({ error: "BAD_REQUEST", message: "comment must be a string up to 500 characters" }, { status: 400 });
  }

  const score = clampScore(qualityScore);
  const tier = scoreToTier(score);
  const note = typeof surfaceNote === "string" ? surfaceNote.trim() || null : surfaceNote === null ? null : undefined;
  const reportComment = typeof comment === "string" && comment.trim() ? comment.trim() : (note ?? null);

  try {
    const [segment] = await prisma.$transaction([
      prisma.roadSegment.update({
        where: { id },
        data: { qualityScore: score, qualityTier: tier, ...(note !== undefined ? { surfaceNote: note } : {}) },
        select: SEGMENT_SELECT,
      }),
      prisma.roadReport.create({ data: { segmentId: id, score, comment: reportComment } }),
    ]);
    invalidateRoadGraph();
    return NextResponse.json({ segment });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2025" || err.code === "P2003")) {
      return NextResponse.json({ error: "NOT_FOUND", message: "Road segment not found" }, { status: 404 });
    }
    console.error("[roads/:id] update error:", err);
    return NextResponse.json({ error: "DB_UNAVAILABLE", message: "Failed to save rating" }, { status: 503 });
  }
}
