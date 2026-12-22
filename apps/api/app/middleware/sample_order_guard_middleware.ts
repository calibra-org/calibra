import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { sampleOrderRefusal } from "#exceptions/sample_errors";
import { sampleIds } from "#services/samples/sample_flags";

const READS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

/** Every order id a write names: the route's own order, or the items of a batch. */
function namedOrders(ctx: HttpContext): number[] {
    const own: unknown = ctx.params.order_id ?? ctx.params.id;
    if (own !== undefined) return [Number(own)];
    const { update, delete: remove } = ctx.request.only(["update", "delete"]) as { update?: unknown; delete?: unknown };
    const updates = Array.isArray(update) ? update.map((item: unknown) => (item as { id?: unknown } | null)?.id) : [];
    return [...updates, ...(Array.isArray(remove) ? remove : [])].map(Number);
}

/**
 * Mounted on every admin order route group: a sample order is read-only, so any write that names one
 * is refused with 409 `E_SAMPLE_ORDER` before the controller runs. It sits on the groups rather than in
 * the actions, so an order route added later is covered too.
 */
export default class SampleOrderGuardMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        if (READS.has(ctx.request.method())) return next();
        const samples = await sampleIds(
            "order",
            namedOrders(ctx).filter((id) => Number.isSafeInteger(id) && id > 0),
        );
        if (samples.size > 0) throw sampleOrderRefusal([...samples]);
        return next();
    }
}
