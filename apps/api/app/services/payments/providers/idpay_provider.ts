import { TodoPspProvider } from "#services/payments/providers/todo_provider";
import type { PspProviderMetadata } from "#services/payments/psp_provider";

/**
 * IDPay — not integrated yet. Public v1.1 API (verify before relying on it):
 * `POST https://api.idpay.ir/v1.1/payment` with `X-API-KEY` + `X-SANDBOX: 1` headers and
 * `{ order_id, amount, callback, name, phone, mail, desc }` → `{ id, link }`; the shopper returns
 * by POST with `status`, `track_id`, `id`, `order_id`; `POST /v1.1/payment/verify` `{ id, order_id }`
 * → `status: 100` (101 = already verified) with `track_id` and `payment.card_no`. Amounts in Rial.
 */
export class IdpayProvider extends TodoPspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "idpay",
        displayName: { fa: "آیدی‌پی", en: "IDPay" },
        status: "stub",
        amountUnit: "rial",
        capabilities: { refunds: true, partialRefunds: false, inquiry: true, webhook: false },
        docsUrl: "https://idpay.ir/web-service/v1.1/",
        settings: [
            { key: "api_key", type: "secret", required: true, label: { fa: "کلید API", en: "API key" } },
            { key: "sandbox", type: "boolean", default: false, label: { fa: "حالت Sandbox", en: "Sandbox mode" } },
        ],
    };
}

export const idpayProvider = new IdpayProvider();
