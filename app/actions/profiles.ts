"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "../auth";
import {
  createProfile,
  ensureViewer,
  getActiveProfile,
  recordAudit,
  setActiveProfile,
  updateProfileAppearance,
  updateProfilePreferences,
} from "@/db/runtime";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, normalizeLocale } from "../i18n/config";
import { getMongoDb } from "@/lib/mongodb";

async function syncProfileToMongo(params: {
  id: string;
  userId: string;
  userEmail: string;
  patch: Record<string, unknown>;
}) {
  try {
    const db = await getMongoDb();
    const nowIso = new Date().toISOString();
    await db.collection("profiles").updateOne(
      { id: params.id },
      {
        $set: {
          id: params.id,
          userId: params.userId,
          userEmail: params.userEmail,
          ...params.patch,
          updatedAt: nowIso,
        },
        $setOnInsert: {
          createdAt: nowIso,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    console.warn("[syncProfileToMongo] error:", error);
  }
}

async function trackProfileEvent(eventType: string, extra: Record<string, unknown> = {}) {
  try {
    const db = await getMongoDb();
    await db.collection("analytics_events").insertOne({
      eventType,
      category: "essential",
      createdAt: new Date().toISOString(),
      ...extra,
    });
  } catch (error) {
    console.warn("[trackProfileEvent] error:", error);
  }
}

export async function createProfileAction(formData: FormData) {
  const user = await requireUser("/profiles");
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2 || name.length > 30) return;
  const isKids = formData.get("isKids") === "on";
  const viewer = await ensureViewer(user.email, user.displayName);
  await createProfile(viewer.id, name, isKids);
  const createdProfile = await getActiveProfile(viewer.id);
  const profileId = createdProfile?.id || `profile-${Date.now()}`;
  await syncProfileToMongo({
    id: profileId,
    userId: viewer.id,
    userEmail: user.email,
    patch: {
      name: createdProfile?.name ?? name,
      isKids: createdProfile?.isKids ?? isKids,
      maturity: createdProfile?.maturity ?? (isKids ? "T7" : "T18"),
      locale: createdProfile?.locale ?? "vi",
      isActive: true,
    },
  });
  await trackProfileEvent("profile.created", { userId: viewer.id, profileId, name });
  await recordAudit(user.email, "profile.created", name);
  revalidatePath("/profiles");
}

export async function selectProfileAction(formData: FormData) {
  const user = await requireUser("/profiles");
  const viewer = await ensureViewer(user.email, user.displayName);
  const profileId = String(formData.get("profileId") ?? "");
  await setActiveProfile(viewer.id, profileId);
  const selectedProfile = await getActiveProfile(viewer.id);
  (await cookies()).set(LOCALE_COOKIE, normalizeLocale(selectedProfile.locale), { path: "/", sameSite: "lax", maxAge: 365 * 24 * 60 * 60 });
  await syncProfileToMongo({
    id: selectedProfile.id || profileId,
    userId: viewer.id,
    userEmail: user.email,
    patch: {
      name: selectedProfile.name,
      isKids: selectedProfile.isKids,
      maturity: selectedProfile.maturity,
      locale: selectedProfile.locale,
      isActive: true,
    },
  });
  await trackProfileEvent("profile.selected", { userId: viewer.id, profileId: selectedProfile.id || profileId });
  await recordAudit(user.email, "profile.selected", profileId);
  revalidatePath("/");
  revalidatePath("/profiles");
}

export async function updateProfileAction(formData: FormData) {
  const user = await requireUser("/profiles");
  const viewer = await ensureViewer(user.email, user.displayName);
  const profileId = String(formData.get("profileId") ?? "");
  const preferences = {
    maturity: String(formData.get("maturity") ?? "T18"),
    subtitleLanguage: String(formData.get("subtitleLanguage") ?? "vi"),
    autoplayNext: formData.get("autoplayNext") === "on",
    autoplayPreviews: formData.get("autoplayPreviews") === "on",
  };
  await updateProfilePreferences(viewer.id, profileId, preferences);
  await syncProfileToMongo({
    id: profileId,
    userId: viewer.id,
    userEmail: user.email,
    patch: preferences,
  });
  await trackProfileEvent("profile.preferences_updated", { userId: viewer.id, profileId, ...preferences });
  await recordAudit(user.email, "profile.preferences.updated", profileId);
  revalidatePath("/profiles");
}

export async function updateProfileAppearanceAction(formData: FormData) {
  const user = await requireUser("/profiles");
  const viewer = await ensureViewer(user.email, user.displayName);
  const profileId = String(formData.get("profileId") ?? "");
  const avatar = formData.get("avatar");
  let avatarUrl = String(formData.get("currentAvatarUrl") ?? "") || null;
  if (avatar instanceof File && avatar.size > 0) {
    if (!avatar.type.startsWith("image/") || avatar.size > 500_000) throw new Error("Ảnh đại diện phải là ảnh nhỏ hơn 500 KB.");
    const bytes = new Uint8Array(await avatar.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    avatarUrl = `data:${avatar.type};base64,${btoa(binary)}`;
  }
  if (formData.get("removeAvatar") === "on") avatarUrl = null;
  const appearance = {
    avatarUrl,
    avatarColor: String(formData.get("avatarColor") ?? "#8b7cff"),
    theme: String(formData.get("theme") ?? "cinewave"),
  };
  await updateProfileAppearance(viewer.id, profileId, appearance);
  await syncProfileToMongo({
    id: profileId,
    userId: viewer.id,
    userEmail: user.email,
    patch: appearance,
  });
  await trackProfileEvent("profile.appearance_updated", { userId: viewer.id, profileId, theme: appearance.theme });
  await recordAudit(user.email, "profile.appearance.updated", profileId);
  revalidatePath("/");
  revalidatePath("/profiles");
  revalidatePath("/account");
}
