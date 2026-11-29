import { TodoPspProvider } from "#services/payments/providers/todo_provider";
import type { PspProviderMetadata } from "#services/payments/psp_provider";

/**
 * Pay.ir — not integrated yet. Public API (verify before relying on it):
 * `POST https://pay.ir/pg/send` `{ api, amount, redirect, mobile, factorNumber, description }` →
 * `{ status: 1, token }`; the shopper goes to `https://pay.ir/pg/{token}` and returns with
 * `?status=1&token=…`; `POST https://pay.ir/pg/verify` `{ api, token }` → `{ status: 1, amount,
 * transId, cardNumber }`. `api: "test"` is the documented sandbox key. Amounts in Rial.
 */
export class PayirProvider extends TodoPspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "payir",
        displayName: { fa: "پی‌دات‌آی‌آر", en: "Pay.ir" },
        status: "stub",
        amountUnit: "rial",
        capabilities: { refunds: true, partialRefunds: false, inquiry: false, webhook: false },
        docsUrl: "https://docs.pay.ir/gateway/",
        settings: [{ key: "api_key", type: "secret", required: true, label: { fa: "کلید API", en: "API key" } }],
    };
}

export const payirProvider = new PayirProvider();
