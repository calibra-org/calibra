import { CartRuleException, OrderRuleException } from "#exceptions/domain_exceptions";

/** 409 `E_SAMPLE_ORDER`: a sample order is there to look at; it goes with the samples. */
export function sampleOrderRefusal(orderIds: readonly number[] = []): OrderRuleException {
    return new OrderRuleException("E_SAMPLE_ORDER", "This is a sample order and cannot be changed.", 409, {
        order_ids: orderIds,
    });
}

/** 422 `E_SAMPLE_PRODUCT`: a product the shop has not made its own yet cannot be bought. */
export function sampleProductRefusal(products: ReadonlyArray<{ id: number; name: string }>): CartRuleException {
    return new CartRuleException("E_SAMPLE_PRODUCT", "This is a sample product and cannot be ordered.", 422, {
        product_ids: products.map((product) => product.id),
        products,
    });
}
