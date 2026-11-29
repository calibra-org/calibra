import type { PspAmountUnit } from "#services/payments/psp_provider";

/**
 * Canonical money is integer Rial (`orders.grand_total`, `payment_attempts.amount_minor`). PSPs
 * take either Rial or Toman (1 Toman = 10 Rial). Conversion is exact or it refuses: rounding a
 * payable amount would make the PSP charge something other than the locked attempt amount and
 * turn into an amount mismatch at verify.
 */
export class AmountNotRepresentableError extends Error {
    readonly errorCode = "amount_not_representable";

    constructor(rial: number, unit: PspAmountUnit) {
        super(`Amount ${rial} IRR cannot be expressed exactly in ${unit}`);
        this.name = "AmountNotRepresentableError";
    }
}

export function rialToProviderAmount(rial: number, unit: PspAmountUnit): number {
    if (!Number.isSafeInteger(rial) || rial < 0) throw new AmountNotRepresentableError(rial, unit);
    if (unit === "rial") return rial;
    if (rial % 10 !== 0) throw new AmountNotRepresentableError(rial, unit);
    return rial / 10;
}

export function providerAmountToRial(amount: number, unit: PspAmountUnit): number {
    return unit === "rial" ? amount : amount * 10;
}
