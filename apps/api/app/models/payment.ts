import { PaymentSchema } from "#database/schema";

/**
 * A manually recorded payment against one invoice (global control-plane data). Writes go through
 * `PaymentService`; the model exists so the payments ledger can ride the TableView primitive.
 */
export default class Payment extends PaymentSchema {
    static table = "payments";
}
