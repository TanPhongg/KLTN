"use server";

import { redirect } from "next/navigation";
import { requireUser } from "../auth";
import { createPaymentInvoice, ensureViewer, getActiveProfile, recordAudit } from "@/db/runtime";
import { findMembershipPlan } from "@/lib/membership";
import { paymentConfigurationStatus } from "../payment-config";
import { getMongoDb } from "@/lib/mongodb";

export async function createPaymentInvoiceAction(formData: FormData) {
  if (!paymentConfigurationStatus().ready) redirect("/plans?error=payment-unavailable");
  const user = await requireUser("/plans");
  const viewer = await ensureViewer(user.email, user.displayName);
  const profile = await getActiveProfile(viewer.id).catch(() => null);
  const plan = findMembershipPlan(String(formData.get("planCode") ?? ""));
  if (!plan) redirect("/plans?error=invalid-plan");
  const invoice = await createPaymentInvoice(viewer.id, plan.code, plan.amountVnd);
  const nowIso = new Date().toISOString();

  try {
    const db = await getMongoDb();
    const orderId = String(invoice.id || crypto.randomUUID());
    const transferContent = String(invoice.transferContent ?? orderId);
    await db.collection("payments").updateOne(
      { orderId },
      {
        $set: {
          orderId,
          invoiceId: invoice.id ?? orderId,
          transferContent,
          paymentCode: transferContent,
          expiresAt: invoice.expiresAt ?? null,
          userId: viewer.id,
          userEmail: user.email,
          profileId: profile?.id ?? null,
          planCode: plan.code,
          amountVnd: plan.amountVnd,
          currency: "VND",
          status: String(invoice.status ?? "pending"),
          updatedAt: nowIso,
        },
        $setOnInsert: {
          createdAt: nowIso,
        },
      },
      { upsert: true },
    );

    await db.collection("analytics_events").insertOne({
      userId: viewer.id,
      profileId: profile?.id ?? null,
      eventType: "payment.invoice_created",
      orderId,
      transferContent,
      planCode: plan.code,
      amountVnd: plan.amountVnd,
      category: "essential",
      createdAt: nowIso,
    });
  } catch (error) {
    console.warn("[createPaymentInvoiceAction] Mongo sync error:", error);
  }

  await recordAudit(user.email, "payment.invoice.created", `${invoice.id}:${plan.code}`);
  redirect(`/checkout/${invoice.id}`);
}