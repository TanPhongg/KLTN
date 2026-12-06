import { NextResponse } from "next/server";
import { getCurrentUser } from "../../auth";
import { ensureViewer, getActiveProfile, isInWatchlist, recordAnalytics, setWatchlist } from "@/db/runtime";
import { findMovie } from "@/lib/catalog";
import { isTrustedMutation, readJsonBody } from "@/app/lib/request-security";
import { getMongoDb } from "@/lib/mongodb";

async function hasKnownMovie(movieId: string): Promise<boolean> {
  if (!movieId) return false;
  if (findMovie(movieId)) return true;
  try {
    const db = await getMongoDb();
    const doc = await db.collection("movies").findOne({
      $or: [{ id: movieId }, { slug: movieId }, { movieId }],
    });
    return Boolean(doc);
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "AUTH_REQUIRED" }, { status: 401 });
  const movieId = new URL(request.url).searchParams.get("movieId") ?? "";
  if (!(await hasKnownMovie(movieId))) {
    return NextResponse.json({ error: "MOVIE_NOT_FOUND" }, { status: 404 });
  }
  const viewer = await ensureViewer(user.email, user.displayName);
  const profile = await getActiveProfile(viewer.id);
  return NextResponse.json({ saved: await isInWatchlist(viewer.id, profile.id, movieId) });
}

export async function PUT(request: Request) {
  if (!isTrustedMutation(request)) return NextResponse.json({ error: "CROSS_SITE_REQUEST" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "AUTH_REQUIRED" }, { status: 401 });
  const parsed = await readJsonBody<{ movieId?: string; saved?: boolean }>(request);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const payload = parsed.value;
  if (!payload.movieId || !(await hasKnownMovie(payload.movieId)) || typeof payload.saved !== "boolean") {
    return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 400 });
  }

  try {
    const viewer = await ensureViewer(user.email, user.displayName);
    const profile = await getActiveProfile(viewer.id);
    const nowIso = new Date().toISOString();

    await setWatchlist(viewer.id, profile.id, payload.movieId, payload.saved);
    await recordAnalytics(
      profile.id,
      payload.saved ? "watchlist.saved" : "watchlist.removed",
      { movieId: payload.movieId },
      "essential"
    );

    const db = await getMongoDb();
    const filter = { userId: viewer.id, profileId: profile.id, movieId: payload.movieId };
    if (payload.saved) {
      const existing = await db.collection("watchlist_items").findOne<{ createdAt?: string }>(filter);
      await db.collection("watchlist_items").updateOne(
        filter,
        {
          $set: {
            userId: viewer.id,
            userEmail: user.email,
            profileId: profile.id,
            movieId: payload.movieId,
            saved: true,
            updatedAt: nowIso,
            createdAt: existing?.createdAt ?? nowIso,
          },
        },
        { upsert: true }
      );
    } else {
      await db.collection("watchlist_items").deleteOne(filter);
    }

    await db.collection("analytics_events").insertOne({
      profileId: profile.id,
      userId: viewer.id,
      eventType: payload.saved ? "watchlist.saved" : "watchlist.removed",
      movieId: payload.movieId,
      category: "essential",
      createdAt: nowIso,
    });

    return NextResponse.json({ saved: payload.saved });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[PUT /api/watchlist] error:", message);
    return NextResponse.json({ error: "WATCHLIST_SYNC_FAILED", detail: message }, { status: 500 });
  }
}