"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useCallback, useEffect, useRef, useState, useTransition } from "react";

import { saveAddress } from "#/actions/account";
import { acceptCurrentPrice, selectDeliverySlot, selectShippingRate, setCartDestination } from "#/actions/cart";
import { type PlaceOrderInput, placeOrder, startCheckoutVerification } from "#/actions/checkout";
import { chooseDeliverTo } from "#/actions/location";
import type { ActionFailure } from "#/actions/result";
import {
    ADDRESS_FIELD_ORDER,
    type AddressDraft,
    type AddressErrors,
    type AddressField,
    type AddressOwner,
    addressFieldFor,
    emptyAddressDraft,
    preselectAddress,
    validateAddressDraft,
    validateAddressField,
} from "#/lib/address";
import { cartBlockers, lineIssues } from "#/lib/cart";
import { defaultVerificationPhone, needsPhoneVerification, rememberAccountWelcome } from "#/lib/checkout-account";
import { type CheckoutScope, type CheckoutStep, checkoutGaps, recoveryFor, refusesWholeCart } from "#/lib/checkout-flow";
import { isEmail, isSafeRedirect } from "#/lib/checkout-validation";
import { bffUrl, useBffRead } from "#/lib/client/bff";
import { useCheckoutVerification } from "#/lib/client/use-checkout-verification";
import type { Cart, CustomerAddress, DeliverySlotCalendar, PaymentMethod } from "#/lib/data";
import type { RefusedProduct } from "#/lib/errors";
import { useRouter } from "#/lib/i18n/navigation";
import { asciiDigits, normalizeIranMobile } from "#/lib/phone";
import { recordPurchases } from "#/lib/recs/device";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/** A guest's typed address survives the OTP sign-in reload here, then goes into their address book. */
const GUEST_DRAFT_KEY = "raayti:checkout-address";

function readStash(): AddressDraft | null {
    try {
        const raw = window.sessionStorage.getItem(GUEST_DRAFT_KEY);
        return raw ? (JSON.parse(raw) as AddressDraft) : null;
    } catch {
        return null;
    }
}

function writeStash(draft: AddressDraft | null): void {
    try {
        if (draft) window.sessionStorage.setItem(GUEST_DRAFT_KEY, JSON.stringify(draft));
        else window.sessionStorage.removeItem(GUEST_DRAFT_KEY);
    } catch {
        /** Storage blocked (private mode): the guest simply retypes after signing in. */
    }
}

function newKey(): string {
    return typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** A refusal from "place order", explained where the shopper is. */
export type CheckoutProblem = {
    message: string;
    code: string | null;
    retryable: boolean;
    /** The items the refusal is about, named under the message (`E_SAMPLE_PRODUCT`). */
    products?: RefusedProduct[];
};

/** Refusals that are nobody's mistake: shown as a calm warning, not as an error. */
export function problemTone(code: string | null): "warning" | "danger" {
    return code === "E_PRICE_CHANGED" || code === "E_SAMPLE_PRODUCT" ? "warning" : "danger";
}

export type { CheckoutScope, CheckoutStep } from "#/lib/checkout-flow";

/** Problem codes whose fix is back in the cart (a line changed under the shopper). */
export const CART_FIX_CODES = new Set([
    "E_CART_EMPTY",
    "E_ORDER_EMPTY",
    "E_DRAFT_MISSING",
    "E_OUT_OF_STOCK",
    "E_INSUFFICIENT_STOCK",
    "E_PRODUCT_UNAVAILABLE",
    "E_SAMPLE_PRODUCT",
]);

export interface CheckoutControllerOptions {
    initialCart: Cart;
    methods: PaymentMethod[];
    addresses: CustomerAddress[];
    owner: AddressOwner | null;
    signedIn: boolean;
    preferredAddressId: string | null;
    guestDestination: { regionId: number; cityId: number | null; cityName: string | null } | null;
    /** The id prefix of the address form's fields (the first invalid one gets focus). */
    addressIdPrefix: string;
    /** Show a transient message (each template has its own toast). */
    notify: (message: { tone: "success" | "error"; title: string }) => void;
    /** Bring an incomplete step into view (each template lays its steps out differently). */
    onInvalid?: (step: CheckoutStep) => void;
    /** Every cart the API hands back (e.g. to keep a shared cart cache in step). */
    onCart?: (cart: Cart) => void;
    /**
     * The shop creates an account for guest buyers: "place order" first verifies the buyer's mobile
     * (a texted code), which signs them up — or in, when the number already has an account.
     */
    guestAutoAccount?: boolean;
    /** The verification step opened / closed (a template drives its sheet or dialog from this). */
    onVerificationOpenChange?: (open: boolean) => void;
}

/**
 * The checkout's state and rules, shared by every storefront template — presentation stays in the
 * template, the business logic lives here once:
 *
 * - **Destination**: a signed-in shopper's saved address is preselected (deliver-to choice → last
 *   used → default); others type the smart form. A guest's typed address is stashed across the OTP
 *   sign-in reload and filed into the new address book on return.
 * - **Delivery**: the cart is pointed at the destination's province (rates come back, the first is
 *   picked when none is), and the delivery calendar follows the selected rate when it books slots.
 * - **Place order**: validation in page order (the caller scrolls via `onInvalid`), one
 *   idempotency key per visit, API field errors mapped back onto the form, stale slot / stock /
 *   price refusals reload the cart, a PSP redirect only to a safe URL, else the success page.
 */
export function useCheckoutController({
    initialCart,
    methods,
    addresses: initialAddresses,
    owner,
    signedIn,
    preferredAddressId,
    guestDestination,
    addressIdPrefix,
    notify,
    onInvalid,
    onCart,
    guestAutoAccount = false,
    onVerificationOpenChange,
}: CheckoutControllerOptions) {
    const t = useTranslations("checkout");
    const td = useTranslations("delivery");
    const ta = useTranslations("addresses");
    const router = useRouter();
    const run = useActionRunner();
    const read = useBffRead();
    const locale = useLocale();
    /** Re-read the cart (`GET /api/cart`) after the API refused because something changed under the shopper. */
    const reloadCart = useCallback(() => read<Cart | null>(bffUrl("/api/cart", locale)), [locale, read]);

    const [addresses, setAddresses] = useState<CustomerAddress[]>(initialAddresses);
    const [selected, setSelected] = useState<CustomerAddress | null>(() =>
        preselectAddress(initialAddresses, preferredAddressId),
    );
    const [draft, setDraft] = useState<AddressDraft>(() => {
        const base = emptyAddressDraft(owner ?? undefined);
        if (guestDestination) {
            return {
                ...base,
                regionId: guestDestination.regionId,
                cityId: guestDestination.cityId,
                city: guestDestination.cityName ?? "",
            };
        }
        return base;
    });
    const [draftErrors, setDraftErrors] = useState<AddressErrors>({});
    const [draftMessages, setDraftMessages] = useState<Partial<Record<AddressField, string>>>({});
    const [saveToBook, setSaveToBook] = useState(true);
    const [email, setEmail] = useState("");

    const [cart, setCartState] = useState(initialCart);
    const [calendar, setCalendar] = useState<DeliverySlotCalendar | null>(null);
    const [slotsError, setSlotsError] = useState<string | null>(null);
    const [methodId, setMethodId] = useState<number | null>(methods[0]?.id ?? null);
    const [note, setNote] = useState("");
    const [stepError, setStepError] = useState<Partial<Record<CheckoutStep, string>>>({});
    const [problem, setProblem] = useState<CheckoutProblem | null>(null);
    const [ratesError, setRatesError] = useState<string | null>(null);
    const [redirectingTo, setRedirectingTo] = useState<string | null>(null);
    const [showManualLink, setShowManualLink] = useState(false);
    const [ratesPending, startRates] = useTransition();
    const [slotPending, startSlot] = useTransition();
    const [placing, startPlacing] = useTransition();
    const [acceptingPrices, startAcceptingPrices] = useTransition();
    const idempotencyKey = useRef(newKey());

    const onCartRef = useRef(onCart);
    useEffect(() => {
        onCartRef.current = onCart;
    }, [onCart]);
    const setCart = useCallback((next: Cart) => {
        setCartState(next);
        onCartRef.current?.(next);
    }, []);

    /** Take a cart changed elsewhere on the page (a coupon applied through the shared cart cache). */
    const adoptCart = useCallback((next: Cart) => setCartState(next), []);

    const usingSaved = signedIn && selected !== null;
    const destination = usingSaved
        ? { regionId: selected.region_id ?? null, postcode: selected.postcode ?? "" }
        : { regionId: draft.regionId, postcode: draft.postcode };
    const selectedRate = cart.shipping_rates.find((r) => r.selected) ?? null;
    const method = methods.find((m) => m.id === methodId) ?? null;
    const needsShipping = cart.totals.needs_shipping;
    const blockers = cartBlockers(cart.items);
    /** Every blocking line is only repriced: checkout can fix it in place ("use the new prices"); anything else needs the cart. */
    const pricesOnlyChanged =
        blockers.length > 0 && blockers.every((b) => b.issues.every((issue) => issue.kind === "priceChanged"));
    const slotRequired = cart.delivery_slot?.required ?? false;
    const slotSelected = cart.delivery_slot?.selected ?? null;

    const addressDone = usingSaved || Object.keys(validateAddressDraft(draft)).length === 0;
    const shippingDone = !needsShipping || (Boolean(selectedRate) && (!slotRequired || Boolean(slotSelected)));

    const loadSlots = useCallback(() => {
        startSlot(async () => {
            setSlotsError(null);
            const result = await read<DeliverySlotCalendar>(bffUrl("/api/cart/delivery-slots", locale));
            if (result.ok) setCalendar(result.data);
            else setSlotsError(result.error);
        });
    }, [locale, read]);

    const refreshRates = useCallback(
        (region: number, code: string) => {
            startRates(async () => {
                setRatesError(null);
                const postcode = asciiDigits(code).length === 10 ? code : "";
                const result = await run(() => setCartDestination({ regionId: region, postcode: postcode.trim() || null }));
                if (!result.ok) {
                    setRatesError(result.error);
                    return;
                }
                let next = result.data;
                if (!next.shipping_rates.some((r) => r.selected) && next.shipping_rates.length > 0) {
                    const picked = await run(() => selectShippingRate(next.shipping_rates[0]!.id));
                    if (picked.ok) next = picked.data;
                }
                setCart(next);
                setStepError((current) => ({ ...current, shipping: undefined }));
            });
        },
        [run, setCart],
    );

    /** Point the cart at the preselected destination once, so rates (and slots) are ready on arrival. */
    useEffect(() => {
        if (destination.regionId) refreshRates(destination.regionId, destination.postcode);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- run once on mount for the preselected destination
    }, []);

    /** The delivery calendar follows the selected rate: (re)load it whenever the rate changes. */
    const rateId = selectedRate?.id ?? null;
    useEffect(() => {
        if (rateId !== null && slotRequired) loadSlots();
    }, [rateId, slotRequired, loadSlots]);
    /** A calendar loaded for another rate is never shown. */
    const liveCalendar = calendar !== null && calendar.shipping_zone_method_id === rateId ? calendar : null;

    /** Guest → keep the typed address across the OTP reload. Signed in → file a stashed address. */
    useEffect(() => {
        const stash = readStash();
        if (!stash) return;
        if (!signedIn) {
            // oxlint-disable-next-line react/set-state-in-effect -- sessionStorage only exists after hydration, so the stashed draft can only be restored post-mount
            setDraft((current) => (current.addressLine1 ? current : stash));
            return;
        }
        writeStash(null);
        if (Object.keys(validateAddressDraft(stash)).length > 0) {
            setDraft(stash);
            return;
        }
        void run(() => saveAddress({ draft: { ...stash, isDefault: initialAddresses.length === 0 } })).then((result) => {
            if (!result.ok) {
                setDraft(stash);
                return;
            }
            setAddresses((list) => (list.some((a) => a.id === result.data.id) ? list : [result.data, ...list]));
            setSelected(result.data);
            if (result.data.region_id) refreshRates(result.data.region_id, result.data.postcode ?? "");
            notify({ tone: "success", title: ta("savedFromCheckout") });
        });
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- one-time hand-off of the guest's stashed address
    }, []);

    useEffect(() => {
        if (!signedIn && draft.addressLine1.trim() !== "") writeStash(draft);
    }, [draft, signedIn]);

    useEffect(() => {
        if (!redirectingTo) return;
        const timer = setTimeout(() => setShowManualLink(true), 6000);
        return () => clearTimeout(timer);
    }, [redirectingTo]);

    const changeDraft = (next: AddressDraft) => {
        const regionChanged = next.regionId !== draft.regionId;
        setDraft(next);
        setDraftMessages({});
        setStepError((current) => ({ ...current, address: undefined }));
        if (regionChanged && next.regionId) refreshRates(next.regionId, next.postcode);
    };

    const blurDraft = (field: AddressField) => {
        const error = validateAddressField(field, draft);
        setDraftErrors((current) => ({ ...current, [field]: error ?? undefined }));
        if (field === "postcode" && !error && draft.regionId && asciiDigits(draft.postcode) !== (cart.address.postcode ?? "")) {
            refreshRates(draft.regionId, draft.postcode);
        }
    };

    const chooseAddress = (address: CustomerAddress) => {
        setSelected(address);
        setStepError((current) => ({ ...current, address: undefined }));
        if (address.region_id) refreshRates(address.region_id, address.postcode ?? "");
        void run(() => chooseDeliverTo({ addressId: String(address.id) }));
    };

    const onAddressSaved = (address: CustomerAddress) => {
        setAddresses((list) => [address, ...list.filter((a) => a.id !== address.id)]);
        chooseAddress(address);
    };

    const pickRate = (rateIdToPick: number) =>
        startRates(async () => {
            const result = await run(() => selectShippingRate(rateIdToPick));
            if (result.ok) {
                setCart(result.data);
                setStepError((current) => ({ ...current, shipping: undefined }));
            } else {
                if (result.cart) setCart(result.cart);
                notify({ tone: "error", title: result.error });
            }
        });

    const pickSlot = (date: string, windowId: number) => {
        startSlot(async () => {
            const result = await run(() => selectDeliverySlot({ date, windowId }));
            if (result.ok) {
                setCart(result.data);
                setStepError((current) => ({ ...current, slot: undefined }));
                return;
            }
            if (result.cart) setCart(result.cart);
            notify({ tone: "error", title: result.error });
            loadSlots();
        });
    };

    const retryRates = () => {
        if (destination.regionId) refreshRates(destination.regionId, destination.postcode);
    };

    const pickMethod = (id: number) => {
        setMethodId(id);
        setStepError((current) => ({ ...current, payment: undefined }));
    };

    /**
     * Check the steps in `scope`, mark what is missing and bring the first gap into view. Returns
     * whether everything in scope is complete.
     */
    const validate = (scope: CheckoutScope): boolean => {
        const found = usingSaved ? {} : validateAddressDraft(draft);
        if (!usingSaved) setDraftErrors(found);
        const firstField = ADDRESS_FIELD_ORDER.find((field) => found[field as keyof typeof found]);
        const gaps = checkoutGaps({
            scope,
            addressIncomplete: firstField !== undefined,
            emailInvalid: !usingSaved && !signedIn && email.trim() !== "" && !isEmail(email),
            needsShipping,
            hasRate: Boolean(selectedRate),
            slotRequired,
            slotSelected: Boolean(slotSelected),
            hasMethod: Boolean(method),
        });
        const messages: Record<CheckoutStep, string> = {
            address: t("errors.addressIncomplete"),
            email: t("errors.email"),
            shipping: t("errors.shippingRequired"),
            slot: td("required"),
            payment: t("errors.paymentRequired"),
        };
        setStepError(Object.fromEntries(gaps.map((step) => [step, messages[step]])));
        const firstStep = gaps[0];
        if (!firstStep) return true;
        onInvalid?.(firstStep);
        if (firstStep === "address" && firstField) document.getElementById(`${addressIdPrefix}-${firstField}`)?.focus();
        return false;
    };

    /** The guest has proved their mobile in this visit (they are signed in from here on). */
    const [verified, setVerified] = useState(false);

    const orderInput = (): PlaceOrderInput => ({
        destination: usingSaved
            ? { savedAddressId: String(selected.id) }
            : { address: draft, saveToBook: signedIn && saveToBook },
        email,
        paymentGatewayId: methodId!,
        note,
        idempotencyKey: idempotencyKey.current,
    });

    /** A refusal from the API shown where it belongs: on the address field it names, else as the checkout's problem. */
    const showFailure = async (result: ActionFailure) => {
        const field = addressFieldFor(result.field);
        if (field && !usingSaved) {
            setDraftMessages({ [field]: result.error });
            onInvalid?.("address");
            document.getElementById(`${addressIdPrefix}-${field}`)?.focus();
            return;
        }
        const wholeCart = refusesWholeCart(result.products, cart.items);
        setProblem({
            message: wholeCart ? t("samplesOnly", { count: result.products?.length ?? 1 }) : result.error,
            code: result.code,
            retryable: result.retryable,
            products: result.products,
        });
        const recovery = recoveryFor(result.code);
        if (recovery !== null) {
            const fresh = await reloadCart();
            if (fresh.ok && fresh.data) setCart(fresh.data);
        }
        if (recovery === "reload-slots") {
            loadSlots();
            onInvalid?.("slot");
        }
    };

    const verification = useCheckoutVerification({
        run,
        onOpenChange: onVerificationOpenChange,
        onFormFailure: (failure) => void showFailure(failure),
        onVerified: (account) => {
            setVerified(true);
            rememberAccountWelcome(account);
            place();
        },
    });

    const submit = (event?: FormEvent<HTMLFormElement>) => {
        event?.preventDefault();
        if (placing || redirectingTo || verification.sending || verification.verifying) return;
        setProblem(null);
        if (!validate("all") || !methodId) return;
        if (needsPhoneVerification({ signedIn, guestAutoAccount, verified })) {
            const input = orderInput();
            verification.begin(defaultVerificationPhone(draft.phone, normalizeIranMobile), (phone) =>
                startCheckoutVerification({ ...input, phone }),
            );
            return;
        }
        place();
    };

    /** `placeOrder` with this visit's idempotency key, then the gateway or the success page. */
    const place = () => {
        if (!methodId) return;
        startPlacing(async () => {
            const result = await run(() => placeOrder(orderInput()));
            if (!result.ok) {
                await showFailure(result);
                return;
            }
            writeStash(null);
            /** The device's own purchase list: a just-bought item stays out of "Deals for you" (`lib/recs/device.ts`). */
            recordPurchases(
                cart.items.map((line) => line.product_id),
                new Date(),
            );
            const { redirectUrl, orderNumber, orderKey, methodCode } = result.data;
            if (redirectUrl) {
                if (!isSafeRedirect(redirectUrl)) {
                    setProblem({ message: t("errors.redirectFailed"), code: "E_REDIRECT", retryable: true });
                    return;
                }
                setRedirectingTo(redirectUrl);
                window.location.assign(redirectUrl);
                return;
            }
            const qs = new URLSearchParams({
                order_number: String(orderNumber),
                ...(orderKey ? { order_key: orderKey } : {}),
                ...(methodCode ? { method: methodCode } : {}),
            });
            router.replace(routes.checkout.success.generate(undefined, qs));
        });
    };

    /**
     * The answer to `E_PRICE_CHANGED`: a line still holds the price it was added at (a sale or deal
     * ended, the merchant repriced it), and the API refuses to place the order until the shopper
     * takes today's price. Retrying the submit can never succeed, so accept the current price on
     * every repriced line (the API replaces each line), reload the cart so the summary shows the
     * API's new totals, and clear the refusal. The shopper confirms with the normal place button,
     * which now carries the new amount — money is never recomputed here.
     */
    const acceptNewPrices = () => {
        startAcceptingPrices(async () => {
            const repriced = cart.items.filter((line) => lineIssues(line).some((issue) => issue.kind === "priceChanged"));
            for (const line of repriced) {
                const accepted = await run(() =>
                    acceptCurrentPrice({
                        lineId: line.id,
                        productId: line.product_id,
                        variationId: line.variation_id ?? null,
                        quantity: line.quantity,
                    }),
                );
                if (!accepted.ok) {
                    setProblem({ message: accepted.error, code: accepted.code ?? null, retryable: true });
                    return;
                }
            }
            const fresh = await reloadCart();
            if (fresh.ok && fresh.data) setCart(fresh.data);
            idempotencyKey.current = newKey();
            setProblem(null);
        });
    };

    return {
        /** Destination */
        addresses,
        selected,
        usingSaved,
        draft,
        draftErrors,
        draftMessages,
        changeDraft,
        blurDraft,
        chooseAddress,
        onAddressSaved,
        saveToBook,
        setSaveToBook,
        email,
        setEmail,
        addressDone,
        /** Delivery */
        cart,
        adoptCart,
        destination,
        needsShipping,
        selectedRate,
        pickRate,
        ratesPending,
        ratesError,
        retryRates,
        slotRequired,
        slotSelected,
        liveCalendar,
        slotsError,
        slotPending,
        loadSlots,
        pickSlot,
        shippingDone,
        /** Payment */
        methods,
        method,
        methodId,
        pickMethod,
        note,
        setNote,
        /** Placing */
        blockers,
        pricesOnlyChanged,
        stepError,
        problem,
        placing,
        redirectingTo,
        showManualLink,
        canPlace: blockers.length === 0 && methods.length > 0 && !ratesPending,
        validate,
        submit,
        /** The guest's mobile verification before the order is placed (see `useCheckoutVerification`). */
        verification,
        /** Whether "place order" verifies the buyer's mobile first (a guest at a shop that creates accounts). */
        verifiesPhone: needsPhoneVerification({ signedIn, guestAutoAccount, verified }),
        /** Take today's prices after an `E_PRICE_CHANGED` refusal (see {@link acceptNewPrices}). */
        acceptNewPrices,
        acceptingPrices,
    };
}

/** Everything `useCheckoutController` returns (what a template's checkout sections take as `checkout`). */
export type CheckoutController = ReturnType<typeof useCheckoutController>;
