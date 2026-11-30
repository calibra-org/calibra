import "server-only";
import { type AddressOwner, localMobile } from "#/lib/address";
import {
    type Cart,
    type CustomerAddress,
    findOrderByNumber,
    getAddresses,
    getCheckoutSettings,
    getMe,
    getPaymentMethods,
    getRegions,
    loadCart,
    type Order,
    type PaymentMethod,
    type Region,
} from "#/lib/data";
import { devSmsInboxUrl } from "#/lib/dev";
import { deliverTo } from "#/lib/session";

/** Everything a checkout page renders from, template-agnostic. */
export interface CheckoutModel {
    cart: Cart;
    regions: Region[];
    methods: PaymentMethod[];
    addresses: CustomerAddress[];
    owner: AddressOwner | null;
    /** The signed-in shopper as shown ("Signed in as …"): the local mobile, else the email; `null` for a guest. */
    signedInAs: string | null;
    preferredAddressId: string | null;
    guestDestination: { regionId: number; cityId: number | null; cityName: string | null } | null;
    devInboxUrl: string | null;
    /** A guest verifies their mobile just before the order is placed and the purchase signs them up / in. */
    guestAutoAccount: boolean;
}

/**
 * Load checkout: the cart (throws when the API is down → the page's error boundary), regions,
 * payment methods, the signed-in shopper's address book and owner details, and the deliver-to choice
 * that preselects the destination. `null` when the cart is empty — the page sends the shopper back
 * to the cart.
 */
export async function loadCheckout(): Promise<CheckoutModel | null> {
    const [cart, me, regions, methods, chosen, settings] = await Promise.all([
        loadCart(),
        getMe(),
        getRegions(),
        getPaymentMethods(),
        deliverTo(),
        getCheckoutSettings(),
    ]);
    if (!cart || cart.items.length === 0) return null;
    let addresses: CustomerAddress[] = [];
    if (me) {
        try {
            addresses = await getAddresses();
        } catch {
            addresses = [];
        }
    }
    const phone = me?.customer?.phone ?? "";
    const owner = me
        ? {
              firstName: me.customer?.first_name ?? "",
              lastName: me.customer?.last_name ?? "",
              phone: phone ? localMobile(phone) : "",
          }
        : null;
    return {
        cart,
        regions,
        methods,
        addresses,
        owner,
        signedInAs: me ? (phone ? localMobile(phone) : (me.user.email ?? "")) : null,
        preferredAddressId: chosen.addressId,
        guestDestination: chosen.regionId
            ? { regionId: chosen.regionId, cityId: chosen.cityId, cityName: chosen.cityName }
            : null,
        devInboxUrl: devSmsInboxUrl(),
        guestAutoAccount: me === null && settings.guestAutoAccount,
    };
}

/** The query the gateway (or an offline method) appends to the success URL. */
export interface SuccessQuery {
    order_number?: string;
    order_key?: string;
    method?: string;
}

/** What the success page shows. */
export interface CheckoutSuccessModel {
    /** The raw order number from the URL (`null` when missing). */
    orderNumber: string | null;
    /** The signed-in shopper's order (status, total), else `null` (guests see the number only). */
    order: Order | null;
    signedIn: boolean;
    methodCode: string | null;
    /** The chosen method's display name (the shop's own label), else the order's stored title, else `null`. */
    methodName: string | null;
    /** `cod` / `bank_transfer`: the order is placed, payment happens later. */
    offline: boolean;
    /** Bank-transfer payee details when the shopper chose bank transfer. */
    bank: PaymentMethod["instructions"];
}

/**
 * The success page's data: the order behind `order_number` for a signed-in shopper (guests have no
 * order lookup yet), and the payee details for bank transfer.
 */
export async function loadCheckoutSuccess(query: SuccessQuery): Promise<CheckoutSuccessModel> {
    const [me, methods] = await Promise.all([getMe(), getPaymentMethods()]);
    const number = Number(query.order_number);
    let order: Order | null = null;
    if (me && Number.isFinite(number) && number > 0) {
        try {
            order = await findOrderByNumber(number);
        } catch {
            order = null;
        }
    }
    const methodCode = query.method ?? null;
    return {
        orderNumber: query.order_number ?? null,
        order,
        signedIn: me !== null,
        methodCode,
        methodName: methods.find((m) => m.code === methodCode)?.name ?? order?.payment_method_title ?? null,
        offline: methodCode === "cod" || methodCode === "bank_transfer",
        bank: methodCode === "bank_transfer" ? (methods.find((m) => m.code === "bank_transfer")?.instructions ?? null) : null,
    };
}

/** The query the gateway appends to the failed URL (`reason` is a stable code). */
export interface FailedQuery {
    order_number?: string;
    order_key?: string;
    reason?: string;
}

/** What the failed / pending page shows. */
export interface CheckoutFailedModel {
    reason: string;
    /** `verify_pending`: not a failure — the bank is still settling. */
    pending: boolean;
    orderNumber: string | null;
    orderKey: string | null;
    /** The order's status for a signed-in shopper, else `null`. */
    status: string | null;
    orderId: number | null;
    /** The order got paid in the meantime (a late callback or reconcile). */
    paidMeanwhile: boolean;
    methods: PaymentMethod[];
}

/** The failed / pending page's data: the order's live status for a signed-in shopper and the methods to pay again with. */
export async function loadCheckoutFailed(query: FailedQuery): Promise<CheckoutFailedModel> {
    const [me, methods] = await Promise.all([getMe(), getPaymentMethods()]);
    const reason = query.reason ?? "unknown";
    let status: string | null = null;
    let orderId: number | null = null;
    if (me && query.order_number) {
        try {
            const order = await findOrderByNumber(Number(query.order_number));
            status = order?.status ?? null;
            orderId = order?.id ?? null;
        } catch {
            status = null;
        }
    }
    return {
        reason,
        pending: reason === "verify_pending",
        orderNumber: query.order_number ?? null,
        orderKey: query.order_key ?? null,
        status,
        orderId,
        paidMeanwhile: status === "processing" || status === "completed",
        methods,
    };
}
