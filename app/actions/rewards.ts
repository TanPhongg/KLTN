"use server";

import { getCurrentUser } from "../auth";
import { ensureViewer, getActiveProfile } from "@/db/runtime";
import { getMongoDb } from "@/lib/mongodb";

export type RewardRecord = {
  coins: number;
  streak: number;
  lastCheckIn: string;
  claimed: string[];
  redeemed: string[];
  updatedAt?: string;
};

const defaultReward: RewardRecord = {
  coins: 120,
  streak: 2,
  lastCheckIn: "",
  claimed: [],
  redeemed: [],
};

async function resolveRewardIdentity() {
  try {
    const user = await getCurrentUser().catch(() => null);
    if (!user) {
      return { key: "guest:default", userId: null, profileId: null, userEmail: null };
    }
    const viewer = await ensureViewer(user.email, user.displayName).catch(() => null);
    const profile = viewer ? await getActiveProfile(viewer.id).catch(() => null) : null;
    const key = profile?.id ? `profile:${profile.id}` : viewer?.id ? `user:${viewer.id}` : `email:${user.email}`;
    return {
      key,
      userId: viewer?.id ?? null,
      profileId: profile?.id ?? null,
      userEmail: user.email,
    };
  } catch {
    return { key: "guest:default", userId: null, profileId: null, userEmail: null };
  }
}

export async function getRewardStateAction(): Promise<RewardRecord> {
  const identity = await resolveRewardIdentity();
  try {
    const db = await getMongoDb();
    const doc = await db.collection("rewards").findOne<Record<string, unknown>>({ key: identity.key });
    if (!doc) return { ...defaultReward };
    return {
      coins: Number(doc.coins ?? defaultReward.coins),
      streak: Number(doc.streak ?? defaultReward.streak),
      lastCheckIn: String(doc.lastCheckIn ?? ""),
      claimed: Array.isArray(doc.claimed) ? doc.claimed.map(String) : [],
      redeemed: Array.isArray(doc.redeemed) ? doc.redeemed.map(String) : [],
      updatedAt: doc.updatedAt ? String(doc.updatedAt) : undefined,
    };
  } catch (error) {
    console.warn("[getRewardStateAction] Mongo error:", error);
    return { ...defaultReward };
  }
}

export async function saveRewardStateAction(
  nextState: RewardRecord,
  actionMeta?: { action: "check_in" | "claim_mission" | "redeem"; detail?: Record<string, unknown> },
): Promise<RewardRecord> {
  const identity = await resolveRewardIdentity();
  const nowIso = new Date().toISOString();
  const sanitized: RewardRecord = {
    coins: Math.max(0, Number(nextState.coins ?? 0)),
    streak: Math.max(0, Math.min(7, Number(nextState.streak ?? 0))),
    lastCheckIn: String(nextState.lastCheckIn ?? ""),
    claimed: Array.isArray(nextState.claimed) ? Array.from(new Set(nextState.claimed.map(String))) : [],
    redeemed: Array.isArray(nextState.redeemed) ? Array.from(new Set(nextState.redeemed.map(String))) : [],
    updatedAt: nowIso,
  };

  try {
    const db = await getMongoDb();
    await db.collection("rewards").updateOne(
      { key: identity.key },
      {
        $set: {
          key: identity.key,
          userId: identity.userId,
          profileId: identity.profileId,
          userEmail: identity.userEmail,
          ...sanitized,
        },
        $setOnInsert: {
          createdAt: nowIso,
        },
      },
      { upsert: true },
    );

    if (actionMeta) {
      await db.collection("analytics_events").insertOne({
        userId: identity.userId,
        profileId: identity.profileId,
        eventType: `reward.${actionMeta.action}`,
        coins: sanitized.coins,
        streak: sanitized.streak,
        category: "essential",
        createdAt: nowIso,
        ...(actionMeta.detail ?? {}),
      });
    }
  } catch (error) {
    console.warn("[saveRewardStateAction] Mongo error:", error);
  }

  return sanitized;
}
