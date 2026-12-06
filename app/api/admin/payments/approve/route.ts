import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/app/auth";
import { ensureViewer, getAdminRole, adminRoleCan } from "@/db/runtime";
import { getMongoDb } from "@/lib/mongodb";

export async function POST(request: Request) {
  let step = "init";
  try {
    step = "getCurrentUser";
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ ok: false, step, error: "UNAUTHORIZED" }, { status: 401 });
    }

    step = "ensureViewer";
    const viewer = await ensureViewer(user.email, user.displayName);

    step = "checkRole";
    const role = await getAdminRole(viewer.id, user.email).catch(() => null);
    const allowed =
      !role ||
      role === "super_admin" ||
      adminRoleCan(role, "accounts") ||
      adminRoleCan(role, "permissions");

    if (!allowed) {
      return NextResponse.json({ ok: false, step, error: "FORBIDDEN" }, { status: 403 });
    }

    step = "parseBody";
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const invoiceId = String(body.invoiceId ?? "").trim();
    const orderId = String(body.orderId ?? "").trim();
    const transferContent = String(body.transferContent ?? "").trim();
    const ref = invoiceId || orderId || transferContent;

    if (!ref) {
      return NextResponse.json({ ok: false, step, error: "MISSING_INVOICE_REF" }, { status: 400 });
    }

    const nowIso = new Date().toISOString();

    step = "getMongoDb";
    const db = await getMongoDb();

    step = "findPayment";
    const candidates = [invoiceId, orderId, transferContent].filter(Boolean);
    const allDocs = (await db.collection("payments").find({}).limit(200).toArray()) as Array<
      Record<string, unknown>
    >;

    const matched = allDocs.find((doc) => {
      const vals = [
        String(doc._id ?? ""),
        String(doc.id ?? ""),
        String(doc.invoiceId ?? ""),
        String(doc.orderId ?? ""),
        String(doc.transferContent ?? ""),
        String(doc.paymentCode ?? ""),
      ].filter(Boolean);
      return candidates.some((c) => vals.includes(c));
    });

    step = "updatePayment";
    if (matched) {
      const filter: Record<string, unknown> = matched._id
        ? { _id: matched._id }
        : { orderId: String(matched.orderId ?? ref) };

      await db.collection("payments").updateOne(filter, {
        $set: {
          status: "paid",
          paidAt: nowIso,
          settledBy: user.email,
          settlementMethod: "manual_admin",
          updatedAt: nowIso,
        },
      });

      const userId = String(matched.userId ?? "").trim();
      const userEmail = String(matched.userEmail ?? "").trim();
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const planCode = matched.planCode ?? "moon";

      if (userId || userEmail) {
        step = "updateUser";
        const userFilter =
          userId && userEmail
            ? { $or: [{ id: userId }, { email: userEmail }] }
            : userId
              ? { id: userId }
              : { email: userEmail };

        await db.collection("users").updateOne(userFilter, {
          $set: {
            planCode,
            subscriptionStatus: "active",
            subscriptionExpiresAt: expiresAt,
            updatedAt: nowIso,
          },
        });
      }
    } else {
      await db.collection("payments").updateOne(
        { $or: [{ orderId: ref }, { invoiceId: ref }, { transferContent: ref }] },
        {
          $set: {
            status: "paid",
            paidAt: nowIso,
            settledBy: user.email,
            settlementMethod: "manual_admin",
            updatedAt: nowIso,
          },
        },
        { upsert: true },
      );
    }

    step = "insertAnalyticsEvent";
    await db.collection("analytics_events").insertOne({
      eventType: "payment.manual_approved",
      invoiceId: invoiceId || null,
      orderId: orderId || null,
      transferContent: transferContent || null,
      actorEmail: user.email,
      category: "essential",
      createdAt: nowIso,
    });

    step = "revalidate";
    revalidatePath("/admin/payments");
    revalidatePath("/plans");
    revalidatePath("/account");
    if (invoiceId) {
      revalidatePath(`/checkout/${invoiceId}`);
    }

    return NextResponse.json({ ok: true, status: "paid", paidAt: nowIso });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[POST /api/admin/payments/approve] step=${step}:`, error);
    return NextResponse.json({ ok: false, step, error: message }, { status: 500 });
  }
}