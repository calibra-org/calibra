"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useCallback, useEffect, useRef, useState, useTransition } from "react";

import { saveAddress } from "#/actions/account";
import { loadDeliverySlots, reloadCart, selectDeliverySlot, selectShippingRate, setCartDestination } from "#/actions/cart";
import { placeOrder } from "#/actions/checkout";
import { chooseDeliverTo } from "#/actions/location";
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
import { cartBlockers } from "#/lib/cart";
import { isEmail, isSafeRedirect } from "#/lib/checkout-validation";
import type { Cart, CustomerAddress, DeliverySlotCalendar, PaymentMethod } from "#/lib/data";
import { useRouter } from "#/lib/i18n/navigation";
import { asciiDigits } from "#/lib/phone";
import { useActionRunner } from "#/lib/use-action";

/** A guest's typed address survives the OTP sign-in reload here, then goes into their address book. */
const GUEST_DRAFT_KEY = "calibra:checkout-address";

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
export type CheckoutProblem = { message: string; code: string | null; retryable: boolean };

/** The parts of checkout that can be incomplete, in the order the page walks them. */
export type CheckoutStep = "address" | "email" | "shipping" | "slot" | "payment";

/** Which steps a validation pass covers: everything before payment, or the whole order. */
export type CheckoutScope = "delivery" | "all";

const STEP_ORDER: CheckoutStep[] = ["address", "email", "shipping", "slot", "payment"];

/** Problem codes whose fix is back in the cart (a line changed under the shopper). */
export const CART_FIX_CODES = new Set([
    "E_CART_EMPTY",
    "E_ORDER_EMPTY",
    "E_DRAFT_MISSING",
    "E_OUT_OF_STOCK",
    "E_INSUFFICIENT_STOCK",
    "E_PRODUCT_UNAVAILABLE",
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
}: CheckoutControllerOptions) {
    const t = useTranslations("checkout");
    const td = useTranslations("delivery");
    const ta = useTranslations("addresses");
    const router = useRouter();
    const run = useActionRunner();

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
    const slotRequired = cart.delivery_slot?.required ?? false;
    const slotSelected = cart.delivery_slot?.selected ?? null;

    const addressDone = usingSaved || Object.keys(validateAddressDraft(draft)).length === 0;
    const shippingDone = !needsShipping || (Boolean(selectedRate) && (!slotRequired || Boolean(slotSelected)));

    const loadSlots = useCallback(() => {
        startSlot(async () => {
            setSlotsError(null);
            const result = await run(() => loadDeliverySlots());
            if (result.ok) setCalendar(result.data);
            else setSlotsError(result.error);
        });
    }, [run]);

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
        const errors: Partial<Record<CheckoutStep, string>> = {};
        if (!usingSaved) {
            const found = validateAddressDraft(draft);
            setDraftErrors(found);
            const first = ADDRESS_FIELD_ORDER.find((field) => found[field]);
            if (first) {
                errors.address = t("errors.addressIncomplete");
                setStepError(errors);
                onInvalid?.("address");
                document.getElementById(`${addressIdPrefix}-${first}`)?.focus();
                return false;
            }
            if (!signedIn && email.trim() !== "" && !isEmail(email)) errors.email = t("errors.email");
        }
        if (needsShipping && !selectedRate) errors.shipping = t("errors.shippingRequired");
        else if (needsShipping && slotRequired && !slotSelected) errors.slot = td("required");
        if (scope === "all" && !method) errors.payment = t("errors.paymentRequired");
        setStepError(errors);
        const firstStep = STEP_ORDER.find((key) => errors[key]);
        if (firstStep) {
            onInvalid?.(firstStep);
            return false;
        }
        return true;
    };

    const submit = (event?: FormEvent<HTMLFormElement>) => {
        event?.preventDefault();
        if (placing || redirectingTo) return;
        setProblem(null);
        if (!validate("all") || !methodId) return;
        startPlacing(async () => {
            const result = await run(() =>
                placeOrder({
                    destination: usingSaved
                        ? { savedAddressId: String(selected.id) }
                        : { address: draft, saveToBook: signedIn && saveToBook },
                    email,
                    paymentGatewayId: methodId,
                    note,
                    idempotencyKey: idempotencyKey.current,
                }),
            );
            if (!result.ok) {
                const field = addressFieldFor(result.field);
                if (field && !usingSaved) {
                    setDraftMessages({ [field]: result.error });
                    onInvalid?.("address");
                    document.getElementById(`${addressIdPrefix}-${field}`)?.focus();
                    return;
                }
                setProblem({ message: result.error, code: result.code, retryable: result.retryable });
                if (result.code === "E_DELIVERY_SLOT_UNAVAILABLE" || result.code === "E_DELIVERY_SLOT_REQUIRED") {
                    const fresh = await run(() => reloadCart());
                    if (fresh.ok) setCart(fresh.data);
                    loadSlots();
                    onInvalid?.("slot");
                }
                if (
                    result.code === "E_PRICE_CHANGED" ||
                    result.code === "E_INSUFFICIENT_STOCK" ||
                    result.code === "E_OUT_OF_STOCK"
                ) {
                    const fresh = await run(() => reloadCart());
                    if (fresh.ok) setCart(fresh.data);
                }
                return;
            }
            writeStash(null);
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
            router.replace(`/checkout/success?${qs.toString()}`);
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
        stepError,
        problem,
        placing,
        redirectingTo,
        showManualLink,
        canPlace: blockers.length === 0 && methods.length > 0 && !ratesPending,
        validate,
        submit,
    };
}

/** Everything `useCheckoutController` returns (what a template's checkout sections take as `checkout`). */
export type CheckoutController = ReturnType<typeof useCheckoutController>;
