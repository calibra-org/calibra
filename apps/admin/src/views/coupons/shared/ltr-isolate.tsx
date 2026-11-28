import type { ReactNode } from "react";

/**
 * `t.rich` tag renderer for a Latin coupon code inside Persian copy: the `<bdi dir="ltr">` isolate
 * keeps the surrounding «» guillemets on the code's own edges instead of letting the bidi algorithm
 * reorder them around the Latin run.
 */
export function ltrIsolate(chunks: ReactNode) {
    return <bdi dir="ltr">{chunks}</bdi>;
}
