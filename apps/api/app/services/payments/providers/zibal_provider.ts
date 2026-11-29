import { TodoPspProvider } from "#services/payments/providers/todo_provider";
import type { PspProviderMetadata } from "#services/payments/psp_provider";

/**
 * Zibal — not integrated yet. Public API (verify before relying on it):
 * `POST https://gateway.zibal.ir/v1/request` `{ merchant, amount, callbackUrl, orderId, mobile }`
 * → `{ result: 100, trackId }`; the shopper goes to `https://gateway.zibal.ir/start/{trackId}` and
 * returns with `?success=1&trackId=…&status=…`; `POST /v1/verify` `{ merchant, trackId }` →
 * `result: 100` (201 = already verified) with `refNumber` + `cardNumber`; `POST /v1/inquiry` for
 * reconcile. `merchant: "zibal"` is the documented sandbox merchant. Amounts in Rial.
 */
export class ZibalProvider extends TodoPspProvider {
    readonly metadata: PspProviderMetadata = {
        code: "zibal",
        displayName: { fa: "زیبال", en: "Zibal" },
        status: "stub",
        amountUnit: "rial",
        capabilities: { refunds: true, partialRefunds: false, inquiry: true, webhook: false },
        docsUrl: "https://help.zibal.ir/IPG/API/",
        settings: [{ key: "merchant_id", type: "secret", required: true, label: { fa: "کد مرچنت", en: "Merchant code" } }],
    };
}

export const zibalProvider = new ZibalProvider();
