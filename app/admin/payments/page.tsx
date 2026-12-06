import { getMongoDb } from "@/lib/mongodb";
import { formatVnd } from "@/lib/membership";
import { approvePaymentInvoiceAction } from "../../actions/admin";
import { AdminPageHead } from "../AdminPageHead";
import { requireAdminCapability } from "../access";

export const dynamic = "force-dynamic";

type PaymentRow = {
  id: string;
  orderId: string;
  transferContent: string;
  userEmail: string;
  planCode: string;
  amountVnd: number;
  status: string;
};

export default async function AdminPaymentsPage() {
  await requireAdminCapability("accounts");
  let rows: PaymentRow[] = [];

  try {
    const db = await getMongoDb();
    const rawDocs = await db
      .collection("payments")
      .find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    const docs = rawDocs as Array<Record<string, unknown>>;

    rows = docs.map((doc) => {
      const id = String(doc.invoiceId ?? doc.id ?? doc._id ?? "");
      const orderId = String(doc.orderId ?? id);
      const transferContent = String(doc.transferContent ?? doc.paymentCode ?? orderId);
      return {
        id,
        orderId,
        transferContent,
        userEmail: String(doc.userEmail ?? doc.userId ?? "—"),
        planCode: String(doc.planCode ?? "—"),
        amountVnd: Number(doc.amountVnd ?? 0),
        status: String(doc.status ?? "pending"),
      };
    });
  } catch (error) {
    console.warn("[AdminPaymentsPage] Mongo error:", error);
  }

  return (
    <div className="admin-dashboard" translate="no">
      <AdminPageHead
        eyebrow="BILLING OPERATIONS"
        title="Quản lý thanh toán"
        description={`${rows.length} hóa đơn · Xác nhận thủ công các giao dịch đang chờ`}
      />
      <div className="admin-table-v2">
        <div className="admin-table-head">
          <span>Mã hóa đơn</span>
          <span>Khách hàng / Gói</span>
          <span>Số tiền</span>
          <span>Trạng thái & Thao tác</span>
        </div>
        {rows.length ? (
          rows.map((row) => {
            const isDone = row.status === "paid" || row.status === "settled";
            return (
              <div className="admin-table-row" key={`${row.id}-${row.transferContent}`}>
                <span>
                  <span>
                    <b>{row.transferContent}</b>
                    <small>{row.id}</small>
                  </span>
                </span>
                <span>
                  <span>
                    <b>{row.userEmail}</b>
                    <small>Gói: {row.planCode.toUpperCase()}</small>
                  </span>
                </span>
                <span>{formatVnd(row.amountVnd)}</span>
                <span style={{ position: "relative", zIndex: 30 }}>
                  <em className={isDone ? "active" : "locked"}>{row.status}</em>
                  {!isDone ? (
                    <form action={approvePaymentInvoiceAction} style={{ display: "inline-block" }}>
                      <input type="hidden" name="invoiceId" value={row.id} />
                      <input type="hidden" name="orderId" value={row.orderId} />
                      <input type="hidden" name="transferContent" value={row.transferContent} />
                      <button
                        type="submit"
                        style={{
                          cursor: "pointer",
                          position: "relative",
                          zIndex: 31,
                          padding: "5px 10px",
                          borderRadius: 6,
                          background: "#6852d3",
                          color: "#fff",
                          fontWeight: 700,
                        }}
                      >
                        Xác nhận thanh toán
                      </button>
                    </form>
                  ) : (
                    <small>Đã đối soát</small>
                  )}
                </span>
              </div>
            );
          })
        ) : (
          <p>Chưa có hóa đơn nào trong collection payments.</p>
        )}
      </div>
    </div>
  );
}