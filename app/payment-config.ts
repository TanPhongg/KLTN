import { env } from "cloudflare:workers";

type PaymentEnv = {
  PAYMENT_BANK_CODE?: string;
  PAYMENT_BANK_ACCOUNT?: string;
  PAYMENT_ACCOUNT_NAME?: string;
  SEPAY_WEBHOOK_API_KEY?: string;
};

function readPaymentEnv(): PaymentEnv {
  const workerEnv = (env ?? {}) as unknown as PaymentEnv;
  const nodeEnv = (typeof process !== "undefined" ? process.env : {}) as unknown as PaymentEnv;
  return {
    PAYMENT_BANK_CODE: workerEnv.PAYMENT_BANK_CODE || nodeEnv.PAYMENT_BANK_CODE,
    PAYMENT_BANK_ACCOUNT: workerEnv.PAYMENT_BANK_ACCOUNT || nodeEnv.PAYMENT_BANK_ACCOUNT,
    PAYMENT_ACCOUNT_NAME: workerEnv.PAYMENT_ACCOUNT_NAME || nodeEnv.PAYMENT_ACCOUNT_NAME,
    SEPAY_WEBHOOK_API_KEY: workerEnv.SEPAY_WEBHOOK_API_KEY || nodeEnv.SEPAY_WEBHOOK_API_KEY,
  };
}

export function paymentMerchant() {
  const config = readPaymentEnv();
  const merchant = {
    bankCode: (config.PAYMENT_BANK_CODE ?? "").trim().toUpperCase(),
    accountNumber: (config.PAYMENT_BANK_ACCOUNT ?? "").replace(/\s/g, ""),
    accountName: (config.PAYMENT_ACCOUNT_NAME ?? "").trim().toUpperCase(),
  };
  if (
    !/^[A-Z0-9]{2,12}$/.test(merchant.bankCode) ||
    !/^\d{6,24}$/.test(merchant.accountNumber) ||
    merchant.accountName.length < 2
  ) {
    return null;
  }
  return merchant;
}

export function paymentConfigurationStatus() {
  const merchant = paymentMerchant();
  const webhookConfigured = Boolean(sepayWebhookApiKey());
  return {
    merchantConfigured: Boolean(merchant),
    webhookConfigured,
    ready: Boolean(merchant && webhookConfigured),
  };
}

export function sepayWebhookApiKey() {
  return (readPaymentEnv().SEPAY_WEBHOOK_API_KEY ?? "").trim();
}

export function vietQrImageUrl(amountVnd: number, transferContent: string) {
  const merchant = paymentMerchant();
  if (!merchant) throw new Error("PAYMENT_NOT_CONFIGURED");
  const query = new URLSearchParams({
    amount: String(amountVnd),
    addInfo: transferContent,
    accountName: merchant.accountName,
  });
  return `https://img.vietqr.io/image/${encodeURIComponent(merchant.bankCode)}-${encodeURIComponent(merchant.accountNumber)}-compact2.png?${query}`;
}