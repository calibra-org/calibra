import { GatewayNotImplementedException } from "#exceptions/payment_exceptions";
import type {
    PspCallbackInput,
    PspCallContext,
    PspCreatePaymentRequest,
    PspCreatePaymentResult,
    PspParsedCallback,
    PspProvider,
    PspProviderMetadata,
    PspSettings,
    PspVerifyRequest,
    PspVerifyResult,
} from "#services/payments/psp_provider";

/**
 * Base for PSPs the platform knows about but has not integrated yet. Metadata (display name,
 * settings form, amount unit) is real so the admin can prepare credentials; every network call
 * throws `E_GATEWAY_NOT_IMPLEMENTED`. Implementing one means replacing the three `TODO` methods
 * with the PSP's HTTP calls (copy the shape of `ZarinpalProvider`) and flipping `status` to
 * `live` once it passes a sandbox round-trip.
 *
 * `parseCallback` does not throw: a stray shopper redirect must still end in a clean failure
 * redirect, never a 500.
 */
export abstract class TodoPspProvider implements PspProvider {
    abstract readonly metadata: PspProviderMetadata;

    /** TODO: POST the PSP's "request/token" endpoint and return its token + hosted-page URL. */
    async createPayment(_request: PspCreatePaymentRequest, _ctx: PspCallContext): Promise<PspCreatePaymentResult> {
        throw new GatewayNotImplementedException(this.metadata.code, "init");
    }

    /** TODO: read the PSP's token + success flag from the return hop. */
    parseCallback(_input: PspCallbackInput, _settings: PspSettings): PspParsedCallback {
        return { authority: null, status: "failed", raw: { error: "gateway_not_implemented", gateway: this.metadata.code } };
    }

    /** TODO: POST the PSP's verify endpoint and map its codes onto `PspVerifyStatus`. */
    async verifyPayment(_request: PspVerifyRequest, _ctx: PspCallContext): Promise<PspVerifyResult> {
        throw new GatewayNotImplementedException(this.metadata.code, "verify");
    }
}
