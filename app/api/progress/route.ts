import { NextResponse } from "next/server";
import { getCurrentUser } from "../../auth";
import {
  closePlaybackSession,
  deleteViewingActivity,
  ensureViewer,
  findManagedTitle,
  getActiveProfile,
  recordAnalytics,
  saveProgress,
} from "@/db/runtime";
import { findMovie } from "@/lib/catalog";
import { isTrustedMutation, readJsonBody } from "@/app/lib/request-security";
import { getMongoDb } from "@/lib/mongodb";

interface ProgressPayload {
  movieId?: string;
  positionSeconds?: number;
  durationSeconds?: number;
  sessionId?: string;
  final?: boolean;
}

export async function PUT(request: Request) {
  if (!isTrustedMutation(request)) {
    return NextResponse.json({ error: "CROSS_SITE_REQUEST" }, { status: 403 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ignored: true }, { status: 202 });
  }

  const parsed = await readJsonBody<ProgressPayload>(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  const payload = parsed.value;
  const knownMovie = payload.movieId
    ? findMovie(payload.movieId) ?? (await findManagedTitle(payload.movieId))
    : null;

  if (!payload.movieId || !knownMovie || !Number.isFinite(payload.positionSeconds)) {
    return NextResponse.json({ error: "INVALID_PROGRESS" }, { status: 400 });
  }

  const viewer = await ensureViewer(user.email, user.displayName);
  const profile = await getActiveProfile(viewer.id);

  const progressSeconds = Math.max(0, Math.floor(payload.positionSeconds ?? 0));
  const movieDuration =
    typeof (knownMovie as { durationSeconds?: unknown }).durationSeconds === "number"
      ? (knownMovie as { durationSeconds: number }).durationSeconds
      : 0;
  const durationSeconds = Math.max(
    0,
    Math.floor(Number(payload.durationSeconds ?? movieDuration) || 0)
  );
  const completed =
    Boolean(payload.final) || (durationSeconds > 0 && progressSeconds >= durationSeconds * 0.9);
  const nowIso = new Date().toISOString();

  await saveProgress(viewer.id, profile.id, payload.movieId, progressSeconds);
  await recordAnalytics(
    profile.id,
    payload.final ? "playback.session.completed" : "playback.progress",
    { movieId: payload.movieId },
    "essential"
  );
  if (payload.final && payload.sessionId) {
    await closePlaybackSession(viewer.id, payload.sessionId);
  }

  const db = await getMongoDb();
  const existing = await db.collection("watch_progress").findOne<{ createdAt?: string }>({
    userId: viewer.id,
    profileId: profile.id,
    movieId: payload.movieId,
  });

  await db.collection("watch_progress").updateOne(
    {
      userId: viewer.id,
      profileId: profile.id,
      movieId: payload.movieId,
    },
    {
      $set: {
        userId: viewer.id,
        userEmail: user.email,
        profileId: profile.id,
        movieId: payload.movieId,
        progressSeconds,
        positionSeconds: progressSeconds,
        durationSeconds,
        completed,
        lastWatchedAt: nowIso,
        createdAt: existing?.createdAt ?? nowIso,
      },
    },
    { upsert: true }
  );

  await db.collection("analytics_events").insertOne({
    profileId: profile.id,
    userId: viewer.id,
    eventType: payload.final ? "playback.session.completed" : "playback.progress",
    movieId: payload.movieId,
    positionSeconds: progressSeconds,
    category: "essential",
    createdAt: nowIso,
  });

  return NextResponse.json({ saved: true });
}

export async function DELETE(request: Request) {
  if (!isTrustedMutation(request)) {
    return NextResponse.json({ error: "CROSS_SITE_REQUEST" }, { status: 403 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "AUTH_REQUIRED" }, { status: 401 });
  }

  let payload: { movieId?: string } = {};
  try {
    const parsed = await readJsonBody<{ movieId?: string }>(request);
    if (parsed.ok) {
      payload = parsed.value;
    }
  } catch {
    // Empty body means clearing all viewing history for this profile.
  }

  if (payload.movieId && !findMovie(payload.movieId) && !(await findManagedTitle(payload.movieId))) {
    return NextResponse.json({ error: "MOVIE_NOT_FOUND" }, { status: 404 });
  }

  const viewer = await ensureViewer(user.email, user.displayName);
  const profile = await getActiveProfile(viewer.id);
  await deleteViewingActivity(viewer.id, profile.id, payload.movieId);

  const db = await getMongoDb();
  if (payload.movieId) {
    await db.collection("watch_progress").deleteOne({
      userId: viewer.id,
      profileId: profile.id,
      movieId: payload.movieId,
    });
  } else {
    await db.collection("watch_progress").deleteMany({
      userId: viewer.id,
      profileId: profile.id,
    });
  }

  return NextResponse.json({ deleted: true, scope: payload.movieId ? "item" : "all" });
}