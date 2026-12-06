import { getMongoDb } from "@/lib/mongodb";

export const membershipPlans = [
  { code: "moon", name: "Moon", amountVnd: 79_000, quality: "Full HD", streams: 1, note: "Một màn hình, trải nghiệm không quảng cáo" },
  { code: "eclipse", name: "Eclipse", amountVnd: 149_000, quality: "2K", streams: 2, note: "Hai màn hình và âm thanh chất lượng cao" },
  { code: "constellation", name: "Constellation", amountVnd: 219_000, quality: "4K HDR", streams: 4, note: "Bốn màn hình, ưu tiên premiere và Spatial Audio" },
] as const;

export type MembershipPlanCode = (typeof membershipPlans)[number]["code"];

export function findMembershipPlan(value: string) {
  return membershipPlans.find((plan) => plan.code === value.toLowerCase()) ?? null;
}

export function formatVnd(amount: number) {
  return new Intl.NumberFormat("vi-VN").format(amount) + "đ";
}

export async function getLatestPaidPlanForUser(userId: string, email?: string | null) {
  try {
    const db = await getMongoDb();
    const rawDocs = await db.collection("payments").find({}).limit(200).toArray();
    const docs = rawDocs as Array<Record<string, unknown>>;

    const matchedPaid = docs
      .filter((doc) => {
        const st = String(doc.status ?? "").toLowerCase();
        if (st !== "paid" && st !== "settled") return false;
        const docUserId = String(doc.userId ?? "").trim();
        const docEmail = String(doc.userEmail ?? "").trim().toLowerCase();
        const byId = Boolean(userId && docUserId && docUserId === userId);
        const byEmail = Boolean(email && docEmail && docEmail === email.trim().toLowerCase());
        return byId || byEmail;
      })
      .sort((a, b) => {
        const ta = Date.parse(String(b.paidAt ?? b.updatedAt ?? b.createdAt ?? 0)) || 0;
        const tb = Date.parse(String(a.paidAt ?? a.updatedAt ?? a.createdAt ?? 0)) || 0;
        return ta - tb;
      });

    const latest = matchedPaid[0];
    if (!latest) return null;

    const planCodeRaw = String(latest.planCode ?? "").toLowerCase();
    const plan = findMembershipPlan(planCodeRaw);
    return {
      planCode: plan ? plan.code : planCodeRaw || "moon",
      planName: plan ? plan.name : planCodeRaw.toUpperCase() || "Thành viên",
      quality: plan ? plan.quality : "Full HD",
      note: plan ? plan.note : "Gói thành viên đã kích hoạt",
      paidAt: typeof latest.paidAt === "string" ? latest.paidAt : null,
    };
  } catch {
    return null;
  }
}