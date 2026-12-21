"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";

import { paySalesInvoice, recordSalesInvoiceView, saveSalesInvoiceAddress } from "#/actions/sales-invoice";
import { type AddressDraft, emptyAddressDraft } from "#/lib/address";
import { isSafeRedirect } from "#/lib/checkout-validation";
import { useAutoRefresh } from "#/lib/client/use-auto-refresh";
import { formatDate, localDigits } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { phoneHref, salesInvoiceHeading } from "#/lib/sales-invoice/document";
import {
    isOutdatedRefusal,
    type PublicSalesInvoice,
    readPayAnswer,
    RETURN_PARAMS,
    type SalesInvoiceOutcome,
    type SalesInvoiceReturn,
    salesInvoiceViewState,
} from "#/lib/sales-invoice/view-state";
import { useActionRunner } from "#/lib/use-action";

/** How often, and how many times, the page looks for the result of a running payment (2 minutes). */
const POLL_SECONDS = 10;
const POLL_TIMES = 12;

const NOTHING_RETURNED: SalesInvoiceReturn = { payment: null, reason: null, pdfFailed: false };

/** Where this tab keeps the key of the payment it started, so coming back from the gateway can continue it. */
const PAYMENT_STORAGE = "raayti-invoice-payment";

interface StartedPayment {
    path: string;
    key: string;
    gatewayId: number;
}

/** What this tab stored, or `null` (nothing yet, or no storage at all). */
function storedPayment(): string | null {
    try {
        return window.sessionStorage.getItem(PAYMENT_STORAGE);
    } catch {
        return null;
    }
}

/** The payment this tab started for the link on screen, or `null` (another link, another tab). */
function startedPayment(stored: string | null): StartedPayment | null {
    try {
        const payment = JSON.parse(stored ?? "null") as StartedPayment | null;
        return payment?.path === window.location.pathname ? payment : null;
    } catch {
        return null;
    }
}

/** Back from the gateway: that payment is over (or being checked), so there is nothing left to continue. */
function forgetPayment(): void {
    try {
        window.sessionStorage.removeItem(PAYMENT_STORAGE);
    } catch {
        /** No storage, nothing remembered. */
    }
}

/** The page shown again from the browser's back/forward memory: the one time storage changed unseen. */
function onShownAgain(listener: () => void): () => void {
    window.addEventListener("pageshow", listener);
    return () => window.removeEventListener("pageshow", listener);
}

function rememberPayment(payment: StartedPayment): void {
    try {
        window.sessionStorage.setItem(PAYMENT_STORAGE, JSON.stringify(payment));
    } catch {
        /** Without storage the page still pays; it only cannot pick a half-finished payment up again. */
    }
}

/**
 * The sales-invoice page's behaviour, shared by both templates (docs/invoices.md §7.3): the gateway
 * choice, the pay click and what it left behind, the return from the gateway (its query is removed once
 * read, so a refresh shows the API's state), polling while a payment is checked, the delivery address,
 * the countdown's end on this device's clock, and the shop's view beacon.
 *
 * The page keeps one idempotency key for the payment it starts: a double tap opens one payment, and a
 * customer who left the gateway with the back button continues the same one.
 */
export function useSalesInvoice(token: string, invoice: PublicSalesInvoice, initialReturn: SalesInvoiceReturn) {
    const t = useTranslations("salesInvoice");
    const router = useRouter();
    const run = useActionRunner();
    const [returned, setReturned] = useState(initialReturn);
    const [outcome, setOutcome] = useState<SalesInvoiceOutcome | null>(null);
    const [chosen, setChosen] = useState<number | null>(null);
    const [leaving, setLeaving] = useState(false);
    const stored = useSyncExternalStore(onShownAgain, storedPayment, () => null);
    const [endsAt, setEndsAt] = useState<number | null>(null);
    const [pending, startTransition] = useTransition();
    const viewedVersion = useRef<number | null>(null);

    const view = salesInvoiceViewState(invoice, returned, outcome);
    const methods = invoice.payment_methods;
    const method = methods.find((candidate) => candidate.id === chosen) ?? methods[0] ?? null;
    const polling = useAutoRefresh(POLL_SECONDS, POLL_TIMES, view.poll);

    useEffect(() => {
        const url = new URL(window.location.href);
        if (RETURN_PARAMS.some((name) => url.searchParams.has(name))) {
            for (const name of RETURN_PARAMS) url.searchParams.delete(name);
            window.history.replaceState(null, "", `${url.pathname}${url.search}`);
            forgetPayment();
        }
    }, []);

    /** Once per version: a document the shop edited meanwhile is reloaded in place and counts again. */
    useEffect(() => {
        if (viewedVersion.current === invoice.version) return;
        viewedVersion.current = invoice.version;
        void recordSalesInvoiceView(token, invoice.version).catch(() => undefined);
    }, [token, invoice.version]);

    /** The API's clock decides the deadline: the time left is measured from its `server_time`, not this device's. */
    useEffect(() => {
        if (!invoice.expires_at) return;
        const left = Date.parse(invoice.expires_at) - Date.parse(invoice.server_time);
        const deadline = Date.now() + left;
        const frame = requestAnimationFrame(() => setEndsAt(deadline));
        return () => cancelAnimationFrame(frame);
    }, [invoice.expires_at, invoice.server_time]);

    /** Back from the gateway with the browser's button: the page returns frozen mid-redirect. */
    useEffect(() => {
        const thaw = (event: PageTransitionEvent) => {
            if (!event.persisted) return;
            setLeaving(false);
            router.refresh();
        };
        window.addEventListener("pageshow", thaw);
        return () => window.removeEventListener("pageshow", thaw);
    }, [router]);

    const start = (payment: StartedPayment) =>
        startTransition(async () => {
            setOutcome(null);
            setReturned(NOTHING_RETURNED);
            rememberPayment(payment);
            const answer = await run(() =>
                paySalesInvoice(token, {
                    gatewayId: payment.gatewayId,
                    expectedVersion: invoice.version,
                    idempotencyKey: payment.key,
                }),
            );
            const next = readPayAnswer(answer, invoice);
            if ("redirectTo" in next) {
                if (!isSafeRedirect(next.redirectTo)) return setOutcome({ kind: "refused", message: t("redirectFailed") });
                setLeaving(true);
                window.location.assign(next.redirectTo);
                return;
            }
            setOutcome(next.outcome);
            if (next.reload) router.refresh();
        });

    const pay = () => {
        if (!view.canPay || !method || pending || leaving) return;
        const path = window.location.pathname;
        start({ path, gatewayId: method.id, key: startedPayment(storedPayment())?.key ?? `inv-${crypto.randomUUID()}` });
    };

    const resumable = view.phase === "paying" && returned.payment === null ? startedPayment(stored) : null;

    return {
        view,
        returned,
        method,
        chooseMethod: setChosen,
        pay,
        /** Continue the payment this tab started and left; `null` when there is none to continue. */
        resume: resumable ? () => start(resumable) : null,
        busy: pending || leaving,
        polling,
        endsAt,
        /** The deadline passed on screen: ask the API, a moment later so its clock agrees. */
        onExpire: () => window.setTimeout(() => router.refresh(), 1500),
        address: {
            initial: {
                ...emptyAddressDraft(),
                firstName: invoice.buyer.first_name ?? "",
                lastName: invoice.buyer.last_name ?? "",
            } satisfies AddressDraft,
            /** A refusal about the document (someone filled it first, it was paid) reads it again, as a pay click does. */
            save: async (draft: AddressDraft) => {
                const result = await saveSalesInvoiceAddress(token, draft);
                if (!result.ok && isOutdatedRefusal(result.code)) router.refresh();
                return result;
            },
            onSaved: () => router.refresh(),
        },
    };
}

export type SalesInvoiceController = ReturnType<typeof useSalesInvoice>;

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

/** One notice at the top of the page, ready to print. */
export interface SalesInvoiceNotice {
    tone: Tone;
    title: string | null;
    text: string | null;
}

const STATE_TONE: Record<PublicSalesInvoice["state"], Exclude<Tone, "info">> = {
    draft: "neutral",
    open: "warning",
    paying: "warning",
    expired: "danger",
    paid: "success",
    cancelled: "neutral",
};

/** The page's sentences for its current state, the same in both templates. */
export function useSalesInvoiceText(invoice: PublicSalesInvoice, { view }: Pick<SalesInvoiceController, "view">) {
    const t = useTranslations("salesInvoice");
    const tr = useTranslations("reasons");
    const locale = useLocale();
    const heading = salesInvoiceHeading(invoice);
    const digits = (value: number) => localDigits(value, locale);
    const reason = (code: string | null) => tr(code !== null && tr.has(code) ? code : "unknown");

    const banner = (): SalesInvoiceNotice | null => {
        if (view.phase === "paid") {
            return {
                tone: "success",
                title: t("paid.title"),
                text: [
                    invoice.paid_at ? formatDate(invoice.paid_at, locale, true) : null,
                    invoice.order_number === null ? null : t("paid.order", { number: digits(invoice.order_number) }),
                ]
                    .filter(Boolean)
                    .join(" · "),
            };
        }
        if (view.phase === "expired") return { tone: "warning", title: null, text: t("expired", { kind: heading.kind }) };
        if (view.phase === "cancelled") return { tone: "neutral", title: null, text: t("cancelled", { kind: heading.kind }) };
        switch (view.banner?.kind) {
            case "pending":
                return view.banner.returned
                    ? { tone: "info", title: t("confirming"), text: reason("verify_pending") }
                    : { tone: "info", title: null, text: t("pending") };
            case "changed":
                return { tone: "warning", title: null, text: t("changed") };
            case "failed":
                return {
                    tone: "danger",
                    title: t(view.banner.at === "start" ? "startFailed" : "paymentFailed"),
                    text: reason(view.banner.reason),
                };
            case "refused":
                return { tone: "danger", title: null, text: view.banner.message };
            default:
                return null;
        }
    };

    const blocker = (): string | null => {
        if (view.blocker === "unavailable") return t("unavailable", { name: view.unavailable.name ?? "" });
        return view.blocker === "noGateway" ? t("noGateway") : null;
    };

    return {
        title: t(`title.${heading.kind}`),
        number: heading.number === null ? null : t("number", { number: digits(heading.number) }),
        basedOn: heading.basedOn === null ? null : t("basedOn", { number: digits(heading.basedOn) }),
        state: { label: t(`state.${invoice.state}`), tone: STATE_TONE[invoice.state] },
        banner: banner(),
        /** Why the pay button is off, when the shop has to act; the address step explains itself. */
        blocker: blocker(),
        /** Where to call the shop, for every state only the shop can move. */
        phone: phoneHref(invoice.shop_contact.phone) ? invoice.shop_contact.phone : null,
    };
}
