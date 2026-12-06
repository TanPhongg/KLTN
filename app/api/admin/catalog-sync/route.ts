import { NextResponse } from "next/server";
import { getCurrentUser } from "@/app/auth";
import { adminRoleCan, ensureViewer, getAdminRole, recordCatalogSync } from "@/db/runtime";
import { syncTmdbCatalog } from "@/lib/tmdb/sync";
import { isTrustedMutation } from "@/app/lib/request-security";
import { getMongoDb } from "@/lib/mongodb";

async function logCatalogSyncToMongo(entry: {
  actorEmail: string;
  userId: string;
  status: "success" | "failed";
  importedCount: number;
  trailerCount: number;
  errorMessage?: string;
}) {
  try {
    const db = await getMongoDb();
    const nowIso = new Date().toISOString();
    await db.collection("catalog_sync_logs").insertOne({
      id: crypto.randomUUID(),
      actorEmail: entry.actorEmail,
      userId: entry.userId,
      source: "tmdb",
      status: entry.status,
      importedCount: entry.importedCount,
      trailerCount: entry.trailerCount,
      errorMessage: entry.errorMessage ?? null,
      syncedAt: nowIso,
      createdAt: nowIso,
    });

    await db.collection("analytics_events").insertOne({
      userId: entry.userId,
      eventType: `catalog.sync_${entry.status}`,
      importedCount: entry.importedCount,
      trailerCount: entry.trailerCount,
      category: "essential",
      createdAt: nowIso,
    });
  } catch (error) {
    console.warn("[logCatalogSyncToMongo] error:", error);
  }
}

export async function POST(request: Request) {
  if (!isTrustedMutation(request)) return NextResponse.json({ error: "Yêu cầu khác nguồn đã bị từ chối." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Bạn cần đăng nhập để đồng bộ catalog." }, { status: 401 });
  const viewer = await ensureViewer(user.email, user.displayName);
  const role = await getAdminRole(viewer.id, user.email);
  if (!role || !adminRoleCan(role, "content")) {
    return NextResponse.json({ error: "Bạn không có quyền quản trị catalog." }, { status: 403 });
  }

  try {
    const result = await syncTmdbCatalog(18);
    await recordCatalogSync(user.email, "success", result.imported, result.trailerCount);
    await logCatalogSyncToMongo({
      actorEmail: user.email,
      userId: viewer.id,
      status: "success",
      importedCount: result.imported,
      trailerCount: result.trailerCount,
    });
    return NextResponse.json({ imported: result.imported, trailerCount: result.trailerCount });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Đồng bộ catalog không thành công.";
    await recordCatalogSync(user.email, "failed", 0, 0, message).catch(() => undefined);
    await logCatalogSyncToMongo({
      actorEmail: user.email,
      userId: viewer.id,
      status: "failed",
      importedCount: 0,
      trailerCount: 0,
      errorMessage: message,
    });
    return NextResponse.json({ error: message }, { status: 502 });
  }
}