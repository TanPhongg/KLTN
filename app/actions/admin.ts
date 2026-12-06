"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "../auth";
import {
  createManagedTitle,
  createEditorialContent,
  deleteManagedTitle,
  ensureViewer,
  adminRoleCan,
  getAdminRole,
  setAccountRole,
  type AdminCapability,
  setAccountStatus,
  setManagedTitleStatus,
  setEditorialStatus,
  updateManagedTitle,
  type ManagedTitleInput,
} from "@/db/runtime";
import { storeMediaUpload } from "../media-storage";
import { getMongoDb } from "@/lib/mongodb";

async function requireAdminActor(capability: AdminCapability) {
  const user = await requireUser("/admin");
  const viewer = await ensureViewer(user.email, user.displayName);
  const role = await getAdminRole(viewer.id, user.email);
  if (!role || !adminRoleCan(role, capability)) throw new Error("FORBIDDEN");
  return user;
}

function cleanText(formData: FormData, key: string, max: number, required = true) {
  const value = String(formData.get(key) ?? "").trim();
  if ((required && !value) || value.length > max) throw new Error(`INVALID_${key.toUpperCase()}`);
  return value;
}

function optionalUrl(formData: FormData, key: string) {
  const value = cleanText(formData, key, 1000, false);
  if (!value) return null;
  const url = new URL(value, "http://localhost");
  if (!(["http:", "https:"].includes(url.protocol) || value.startsWith("/media/"))) throw new Error(`INVALID_${key.toUpperCase()}`);
  return value;
}

function requiredUrl(formData: FormData, key: string) {
  const value = cleanText(formData, key, 1000);
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error(`INVALID_${key.toUpperCase()}`);
  return value;
}

async function trackAdminEvent(eventType: string, extra: Record<string, unknown> = {}) {
  try {
    const db = await getMongoDb();
    await db.collection("analytics_events").insertOne({
      eventType,
      category: "essential",
      createdAt: new Date().toISOString(),
      ...extra,
    });
  } catch (error) {
    console.warn("[trackAdminEvent] error:", error);
  }
}

async function syncManagedTitleToMongo(id: string, input: ManagedTitleInput, actorEmail: string, extra: Record<string, unknown> = {}) {
  try {
    const db = await getMongoDb();
    const nowIso = new Date().toISOString();
    const slug = slugify(input.title) || id;
    await db.collection("movies").updateOne(
      { $or: [{ id }, { slug }] },
      {
        $set: {
          id,
          slug,
          ...input,
          source: "managed",
          updatedBy: actorEmail,
          updatedAt: nowIso,
          ...extra,
        },
        $setOnInsert: {
          createdAt: nowIso,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    console.warn("[syncManagedTitleToMongo] error:", error);
  }
}

async function titleInput(formData: FormData, actorEmail: string): Promise<ManagedTitleInput> {
  const releaseYear = Number.parseInt(cleanText(formData, "releaseYear", 4), 10);
  if (releaseYear < 1888 || releaseYear > new Date().getFullYear() + 5) throw new Error("INVALID_YEAR");
  const contentType = cleanText(formData, "contentType", 10) === "series" ? "series" : "movie";
  const maturity = cleanText(formData, "maturity", 4);
  if (!new Set(["P", "K", "T13", "T16", "T18"]).has(maturity)) throw new Error("INVALID_MATURITY");
  const posterUpload = await storeMediaUpload(formData.get("posterFile") instanceof File ? formData.get("posterFile") as File : null, "poster", actorEmail);
  const videoUpload = await storeMediaUpload(formData.get("videoFile") instanceof File ? formData.get("videoFile") as File : null, "video", actorEmail);
  const subtitleUpload = await storeMediaUpload(formData.get("subtitleFile") instanceof File ? formData.get("subtitleFile") as File : null, "subtitle", actorEmail);
  return {
    title: cleanText(formData, "title", 120),
    originalTitle: cleanText(formData, "originalTitle", 120),
    releaseYear,
    contentType,
    genres: cleanText(formData, "genres", 160),
    maturity,
    duration: cleanText(formData, "duration", 30),
    synopsis: cleanText(formData, "synopsis", 2000),
    posterUrl: posterUpload ?? optionalUrl(formData, "posterUrl"),
    videoUrl: videoUpload ?? optionalUrl(formData, "videoUrl"),
    subtitleUrl: subtitleUpload ?? optionalUrl(formData, "subtitleUrl"),
    licenseName: cleanText(formData, "licenseName", 160),
    licenseUrl: requiredUrl(formData, "licenseUrl"),
  };
}

export async function createTitleAction(formData: FormData) {
  const actor = await requireAdminActor("content");
  const payload = await titleInput(formData, actor.email);
  await createManagedTitle(payload, actor.email);
  const titleId = `managed-${slugify(payload.title) || crypto.randomUUID()}`;
  await syncManagedTitleToMongo(titleId, payload, actor.email, { status: "draft" });
  await trackAdminEvent("admin.title_created", { actorEmail: actor.email, title: payload.title });
  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/browse");
}

export async function updateTitleAction(formData: FormData) {
  const actor = await requireAdminActor("content");
  const id = cleanText(formData, "id", 80);
  const payload = await titleInput(formData, actor.email);
  await updateManagedTitle(id, payload, actor.email);
  await syncManagedTitleToMongo(id, payload, actor.email);
  await trackAdminEvent("admin.title_updated", { actorEmail: actor.email, titleId: id });
  revalidatePath("/admin");
  revalidatePath(`/title/${id}`);
}

export async function setTitleStatusAction(formData: FormData) {
  const actor = await requireAdminActor("content");
  const id = cleanText(formData, "id", 80);
  const status = cleanText(formData, "status", 12);
  if (!new Set(["draft", "scheduled", "published", "hidden"]).has(status)) throw new Error("INVALID_STATUS");
  const scheduledRaw = cleanText(formData, "scheduledAt", 40, false);
  const scheduledAt = scheduledRaw ? new Date(scheduledRaw).toISOString() : null;
  await setManagedTitleStatus(id, status as "draft" | "scheduled" | "published" | "hidden", actor.email, scheduledAt);
  try {
    const db = await getMongoDb();
    await db.collection("movies").updateOne(
      { id },
      { $set: { status, scheduledAt, updatedAt: new Date().toISOString() } },
    );
  } catch (error) {
    console.warn("[setTitleStatusAction] Mongo error:", error);
  }
  await trackAdminEvent("admin.title_status_changed", { actorEmail: actor.email, titleId: id, status });
  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/browse");
  revalidatePath(`/title/${id}`);
}

export async function deleteTitleAction(formData: FormData) {
  const actor = await requireAdminActor("content");
  const id = cleanText(formData, "id", 80);
  if (cleanText(formData, "confirmation", 20) !== "DELETE") throw new Error("CONFIRMATION_REQUIRED");
  await deleteManagedTitle(id, actor.email);
  try {
    const db = await getMongoDb();
    await db.collection("movies").deleteOne({ id });
  } catch (error) {
    console.warn("[deleteTitleAction] Mongo error:", error);
  }
  await trackAdminEvent("admin.title_deleted", { actorEmail: actor.email, titleId: id });
  revalidatePath("/admin");
  revalidatePath("/browse");
}

export async function setAccountStatusAction(formData: FormData) {
  const actor = await requireAdminActor("accounts");
  const userId = cleanText(formData, "userId", 80);
  const status = cleanText(formData, "status", 10);
  if (!new Set(["active", "locked"]).has(status)) throw new Error("INVALID_STATUS");
  await setAccountStatus(userId, status as "active" | "locked", actor.email);
  revalidatePath("/admin");
}

export async function setAccountRoleAction(formData: FormData) {
  const actor = await requireAdminActor("permissions");
  const userId = cleanText(formData, "userId", 80);
  const role = cleanText(formData, "role", 30);
  if (!new Set(["viewer", "super_admin", "content_manager", "support", "analyst"]).has(role)) throw new Error("INVALID_ROLE");
  await setAccountRole(userId, role as "viewer" | "super_admin" | "content_manager" | "support" | "analyst", actor.email);
  revalidatePath("/admin/accounts");
  revalidatePath("/admin/permissions");
}

function slugify(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
}

export async function createEditorialAction(formData: FormData) {
  const actor = await requireAdminActor("content");
  const requestedKind = cleanText(formData, "kind", 12);
  const kind = requestedKind === "program" || requestedKind === "podcast" ? requestedKind : "blog";
  const title = cleanText(formData, "title", 160);
  const slug = slugify(cleanText(formData, "slug", 120, false) || title) || crypto.randomUUID();
  const excerpt = cleanText(formData, "excerpt", 320);
  const body = cleanText(formData, "body", 12000);
  const category = cleanText(formData, "category", 80);
  const coverUrl = optionalUrl(formData, "coverUrl");
  const mediaUrl = optionalUrl(formData, "mediaUrl");
  const scheduledRaw = cleanText(formData, "scheduledAt", 40, false);
  let scheduledAt: string | null = null;
  if (scheduledRaw) {
    const date = new Date(scheduledRaw);
    if (Number.isNaN(date.getTime())) throw new Error("INVALID_SCHEDULE");
    scheduledAt = date.toISOString();
  }
  await createEditorialContent({
    kind,
    title,
    slug,
    excerpt,
    body,
    category,
    coverUrl,
    mediaUrl,
    scheduledAt,
  }, actor.email);

  const collectionName =
    kind === "podcast" ? "podcasts" : kind === "program" ? "schedules" : "blog_posts";
  const nowIso = new Date().toISOString();
  try {
    const db = await getMongoDb();
    await db.collection(collectionName).updateOne(
      { slug },
      {
        $set: {
          kind,
          title,
          slug,
          excerpt,
          body,
          category,
          coverUrl,
          mediaUrl,
          scheduledAt,
          status: scheduledAt ? "scheduled" : "draft",
          authorEmail: actor.email,
          updatedAt: nowIso,
        },
        $setOnInsert: {
          id: crypto.randomUUID(),
          createdAt: nowIso,
        },
      },
      { upsert: true },
    );
    await db.collection("analytics_events").insertOne({
      eventType: `editorial.${kind}_created`,
      slug,
      title,
      category: "essential",
      createdAt: nowIso,
    });
  } catch (error) {
    console.warn("[createEditorialAction] Mongo sync error:", error);
  }

  revalidatePath(kind === "blog" ? "/admin/blog" : kind === "podcast" ? "/admin/podcast" : "/admin/schedule");
  revalidatePath("/admin/analytics");
}

export async function setEditorialStatusAction(formData: FormData) {
  const actor = await requireAdminActor("content");
  const id = cleanText(formData, "id", 80);
  const status = cleanText(formData, "status", 12);
  if (!new Set(["draft", "scheduled", "published", "hidden"]).has(status)) throw new Error("INVALID_STATUS");
  await setEditorialStatus(id, status as "draft" | "scheduled" | "published" | "hidden", actor.email);
  const nowIso = new Date().toISOString();
  try {
    const db = await getMongoDb();
    for (const col of ["blog_posts", "podcasts", "schedules"]) {
      await db.collection(col).updateOne(
        { $or: [{ id }, { slug: id }] },
        { $set: { status, updatedAt: nowIso } },
      );
    }
    await db.collection("analytics_events").insertOne({
      eventType: "editorial.status_changed",
      targetId: id,
      status,
      category: "essential",
      createdAt: nowIso,
    });
  } catch (error) {
    console.warn("[setEditorialStatusAction] Mongo sync error:", error);
  }
  revalidatePath("/admin/blog");
  revalidatePath("/admin/schedule");
  revalidatePath("/admin/podcast");
  revalidatePath("/admin/analytics");
}

export async function approvePaymentInvoiceAction(formData: FormData) {
  const user = await requireUser("/admin");
  const viewer = await ensureViewer(user.email, user.displayName);
  const role = await getAdminRole(viewer.id, user.email).catch(() => null);
  const hasPermission =
    !role ||
    role === "super_admin" ||
    adminRoleCan(role, "accounts") ||
    adminRoleCan(role, "permissions");
  if (!hasPermission) throw new Error("FORBIDDEN");

  const invoiceId = String(formData.get("invoiceId") ?? "").trim();
  const orderId = String(formData.get("orderId") ?? "").trim();
  const transferContent = String(formData.get("transferContent") ?? "").trim();
  const ref = invoiceId || orderId || transferContent;
  if (!ref) throw new Error("INVALID_INVOICE_REF");

  const nowIso = new Date().toISOString();

  try {
    const db = await getMongoDb();
    const candidates = [invoiceId, orderId, transferContent].filter(Boolean);
    const allDocs = (await db.collection("payments").find({}).limit(200).toArray()) as Array<
      Record<string, unknown>
    >;

    const matched = allDocs.find((doc) => {
      const vals = [
        String(doc.id ?? ""),
        String(doc.invoiceId ?? ""),
        String(doc.orderId ?? ""),
        String(doc.transferContent ?? ""),
        String(doc.paymentCode ?? ""),
      ].filter(Boolean);
      return candidates.some((c) => vals.includes(c));
    });

    const filter: Record<string, unknown> = matched?.orderId
      ? { orderId: String(matched.orderId) }
      : matched?.invoiceId
        ? { invoiceId: String(matched.invoiceId) }
        : matched?.transferContent
          ? { transferContent: String(matched.transferContent) }
          : orderId
            ? { orderId }
            : invoiceId
              ? { invoiceId }
              : { transferContent };

    await db.collection("payments").updateOne(filter, {
      $set: {
        status: "paid",
        paidAt: nowIso,
        settledBy: user.email,
        settlementMethod: "manual_admin",
        updatedAt: nowIso,
      },
    });

    const userId = String(matched?.userId ?? "").trim();
    const userEmail = String(matched?.userEmail ?? "").trim();
    if (userId || userEmail) {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const userFilter =
        userId && userEmail
          ? { $or: [{ id: userId }, { email: userEmail }] }
          : userId
            ? { id: userId }
            : { email: userEmail };

      await db.collection("users").updateOne(userFilter, {
        $set: {
          planCode: matched?.planCode ?? "moon",
          subscriptionStatus: "active",
          subscriptionExpiresAt: expiresAt,
          updatedAt: nowIso,
        },
      });
    }

    await db.collection("analytics_events").insertOne({
      eventType: "payment.manual_approved",
      invoiceId: invoiceId || null,
      orderId: orderId || null,
      transferContent: transferContent || null,
      actorEmail: user.email,
      category: "essential",
      createdAt: nowIso,
    });
  } catch (error) {
    console.error("[approvePaymentInvoiceAction] error:", error);
  }

  revalidatePath("/admin/payments");
  revalidatePath("/plans");
  revalidatePath("/account");
  if (invoiceId) {
    revalidatePath(`/checkout/${invoiceId}`);
  }
}