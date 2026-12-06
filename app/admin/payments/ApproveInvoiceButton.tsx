"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ApproveInvoiceButton({
  invoiceId,
  orderId,
  transferContent,
}: {
  invoiceId: string;
  orderId: string;
  transferContent: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  async function handleApprove() {
    setLoading(true);
    setErrMsg(null);
    try {
      const res = await fetch("/api/admin/payments/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ invoiceId, orderId, transferContent }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        step?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setErrMsg(`${data.step ? data.step + ": " : ""}${data.error || `HTTP ${res.status}`}`);
        return;
      }
      router.refresh();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <span
      style={{
        display: "inline-flex",
        flexDirection: "column",
        gap: 4,
        position: "relative",
        zIndex: 50,
        pointerEvents: "auto",
      }}
    >
      <button
        type="button"
        onClick={handleApprove}
        disabled={loading}
        style={{
          cursor: "pointer",
          position: "relative",
          zIndex: 51,
          pointerEvents: "auto",
          border: 0,
          borderRadius: 6,
          padding: "5px 10px",
          background: "#6852d3",
          color: "#ffffff",
          fontSize: "0.52rem",
          fontWeight: 700,
        }}
      >
        {loading ? "Đang xác nhận..." : "Xác nhận thanh toán"}
      </button>
      {errMsg ? <small style={{ color: "#d44e64" }}>{errMsg}</small> : null}
    </span>
  );
}