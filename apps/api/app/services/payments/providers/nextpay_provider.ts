import { TodoPspProvider } from "#services/payments/providers/todo_provider";
import type { PspProviderMetadata } from "#services/payments/psp_provider";

/**
 * NextPay — not integrated yet. Public API (verify before relying on it):
 * `POST https://nextpay.org/nx/gateway/token` `{ api_key, order_id, amount, callback_uri }` →
 * `{ code: -1, trans_id }`; the shopper goes to `https://nextpay.org/nx/gateway/payment/{trans_id}`;
 * `POST /nx/gateway/verify` `{ api_key, trans_id, amount }` → `code: 0` on success with
 * `Shaparak_Ref_Id` and `card_holder`. Amounts default to Toman (a Rial `currency` flag is
 * mentioned in community docs — unconfirmed).
 */
export class NextpayProvider extends TodoPspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "nextpay",
        displayName: { fa: "نکست‌پی", en: "NextPay" },
        status: "stub",
        amountUnit: "toman",
        capabilities: { refunds: false, partialRefunds: false, inquiry: false, webhook: false },
        docsUrl: "https://nextpay.org/nx/docs",
        settings: [{ key: "api_key", type: "secret", required: true, label: { fa: "کلید API", en: "API key" } }],
    };
}

export const nextpayProvider = new NextpayProvider();
