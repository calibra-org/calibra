import type Cart from "#models/cart";
import { deliverySlotService, type SelectedSlot } from "#services/delivery_slots/delivery_slot_service";
import type { ShippingRateOption } from "#services/shipping_rate_service";

export interface CartSlotResolution {
    /** The cart's selected shipping method offers time slots, so checkout must pick one. */
    required: boolean;
    /** The stored pick, priced, or `null`. */
    selected: SelectedSlot | null;
    /**
     * The shipping options with the slot surcharge folded into the selected option's cost — feed
     * these to the totals so the surcharge is part of `shipping_total` (and its tax), server-side.
     */
    pricedOptions: ShippingRateOption[];
}

/** `YYYY-MM-DD` of a cart / order `date` column (a Luxon DateTime from Lucid), or `null`. */
export function slotDateOf(value: { toISODate(): string | null } | null | undefined): string | null {
    return value ? value.toISODate() : null;
}

/**
 * Reconcile the cart's delivery-slot pick with its selected shipping rate. A pick that no longer
 * fits (rate cleared or changed to a method without slots, window deleted) is dropped from the
 * cart. Availability is NOT re-checked here — that happens when the slot is chosen and again,
 * under a lock, at submit — so a cart view never fails because a window just filled up.
 */
export async function resolveCartSlot(
    cart: Cart,
    options: ShippingRateOption[],
    selectedRateId: number | null,
): Promise<CartSlotResolution> {
    const storedDate = slotDateOf(cart.deliverySlotDate);
    const storedWindow = cart.deliverySlotWindowId === null ? null : Number(cart.deliverySlotWindowId);
    const option = selectedRateId === null ? null : (options.find((o) => o.id === selectedRateId) ?? null);
    const slots = option ? await deliverySlotService.loadMethodSlots(option.methodId) : null;

    const clear = async () => {
        if (storedDate === null && storedWindow === null) return;
        cart.deliverySlotDate = null;
        cart.deliverySlotWindowId = null;
        await cart.save();
    };

    if (!option || !slots) {
        await clear();
        return { required: false, selected: null, pricedOptions: options };
    }
    if (storedDate === null || storedWindow === null) {
        return { required: true, selected: null, pricedOptions: options };
    }
    const selected = deliverySlotService.priceSlot(slots, storedDate, storedWindow);
    if (!selected) {
        await clear();
        return { required: true, selected: null, pricedOptions: options };
    }
    const pricedOptions =
        selected.surcharge > 0
            ? options.map((o) => (o.id === option.id ? { ...o, cost: o.cost + selected.surcharge } : o))
            : options;
    return { required: true, selected, pricedOptions };
}
