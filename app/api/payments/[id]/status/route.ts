import { getCurrentUser } from "../../../../auth";
import { ensureViewer, getPaymentInvoiceForUser } from "@/db/runtime";
import { getMongoDb } from "@/lib/mongodb";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const viewer = await ensureViewer(user.email, user.displayName);
  const { id } = await params;
  const invoice = await getPaymentInvoiceForUser(id, viewer.id);
  if (!invoice) return Response.json({ error: "Not found" }, { status: 404 });

  let status = invoice.status;
  let paidAt = invoice.paidAt;

  try {
    const db = await getMongoDb();
    const candidates = [id, invoice.id, invoice.transferContent].filter(Boolean);
    const docs = (await db.collection("payments").find({}).limit(200).toArray()) as Array<
      Record<string, unknown>
    >;
    const doc = docs.find((item) => {
      const vals = [
        String(item._id ?? ""),
        String(item.id ?? ""),
        String(item.invoiceId ?? ""),
        String(item.orderId ?? ""),
        String(item.transferContent ?? ""),
        String(item.paymentCode ?? ""),
      ].filter(Boolean);
      return candidates.some((c) => vals.includes(String(c)));
    });

    const mongoStatus = String(doc?.status ?? "").toLowerCase();
    if (mongoStatus === "paid" || mongoStatus === "settled") {
      status = "paid";
      paidAt = typeof doc?.paidAt === "string" ? doc.paidAt : (paidAt ?? new Date().toISOString());
    }
  } catch (error) {
    console.warn("[GET /api/payments/[id]/status] Mongo lookup error:", error);
  }

  return Response.json({ status, paidAt }, { headers: { "cache-control": "no-store" } });
}