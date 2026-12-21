import type { StorefrontSchemas } from "@raayti/sdk";

type Schemas = StorefrontSchemas["schemas"];
export type PublicSalesInvoice = Schemas["PublicSalesInvoice"];
export type SalesInvoicePayResult = Schemas["PublicSalesInvoicePayResult"];

/** What the gateway's return (or the PDF route) appended to the link, already narrowed. */
export interface SalesInvoiceReturn {
    payment: "success" | "failed" | "pending" | null;
    /** A `reasons.*` code. */
    reason: string | null;
    /** The PDF route sent the customer back: the file could not be made just now. */
    pdfFailed: boolean;
}

/** The query parameters {@link salesInvoiceReturn} reads; the page removes them once shown. */
export const RETURN_PARAMS = ["payment", "reason", "pdf"] as const;

type Query = Record<string, string | string[] | undefined>;

/** Read the return parameters. Anything unexpected is ignored: they are typed by whoever has the link. */
export function salesInvoiceReturn(query: Query): SalesInvoiceReturn {
    const { payment, reason, pdf } = query;
    return {
        payment: payment === "success" || payment === "failed" || payment === "pending" ? payment : null,
        reason: typeof reason === "string" && /^[a-z_]{1,64}$/.test(reason) ? reason : null,
        pdfFailed: pdf === "failed",
    };
}

/** What the last pay click left on the page (a redirect leaves nothing: the browser is on its way). */
export type SalesInvoiceOutcome =
    | { kind: "stock_blocked"; version: number; lines: { id: number; name: string }[] }
    | { kind: "init_failed"; reason: string }
    | { kind: "changed" }
    /** Another payment is live. Holds until the page has read the document again (`asOf`). */
    | { kind: "pending"; asOf: string }
    | { kind: "refused"; message: string };

/** A pay call's answer: the outcome union, or a refusal with its code and translated message. */
export type SalesInvoicePayAnswer = { ok: true; data: SalesInvoicePayResult } | { ok: false; code: string | null; error: string };

/**
 * What the page does with a pay call's answer: follow `redirectTo`, or keep `outcome`. `reload` asks for
 * the document again, because the answer says the one on screen is out of date.
 */
export function readPayAnswer(
    answer: SalesInvoicePayAnswer,
    shown: Pick<PublicSalesInvoice, "version" | "server_time">,
): { redirectTo: string } | { outcome: SalesInvoiceOutcome; reload: boolean } {
    if (answer.ok) {
        const { data } = answer;
        if (data.outcome === "redirect") return { redirectTo: data.redirect_url };
        if (data.outcome === "init_failed") return { outcome: { kind: "init_failed", reason: data.reason }, reload: false };
        const lines = data.lines.map((line) => ({ id: line.line_id, name: line.name }));
        return { outcome: { kind: "stock_blocked", version: shown.version, lines }, reload: false };
    }
    if (answer.code === "E_SALES_INVOICE_CHANGED") return { outcome: { kind: "changed" }, reload: true };
    if (answer.code === "E_SALES_INVOICE_PAYMENT_PENDING") {
        return { outcome: { kind: "pending", asOf: shown.server_time }, reload: true };
    }
    return {
        outcome: { kind: "refused", message: answer.error },
        reload: isOutdatedRefusal(answer.code),
    };
}

/** Whether a refusal says the document on screen is out of date, so the page should read it again. */
export function isOutdatedRefusal(code: string | null): boolean {
    return code !== null && /^E_(SALES_INVOICE_|PAYMENT_GATEWAY_INVALID)/.test(code);
}

export type SalesInvoiceBanner =
    | { kind: "changed" }
    /** A payment is being checked; `returned`: this customer just came back from it. */
    | { kind: "pending"; returned: boolean }
    /** `start`: the gateway could not be opened; `payment`: it was, and the payment failed. */
    | { kind: "failed"; at: "start" | "payment"; reason: string | null }
    | { kind: "refused"; message: string };

export interface SalesInvoiceViewState {
    phase: "payable" | "paying" | "expired" | "paid" | "cancelled";
    banner: SalesInvoiceBanner | null;
    /** Why a payable document cannot be paid right now, the hardest reason first. */
    blocker: "unavailable" | "noGateway" | "address" | null;
    /** The rows the shop cannot deliver any more, by id, and the first one's name for the sentence. */
    unavailable: { ids: number[]; name: string | null };
    /** The document still waits for the customer's address; an open address form closes once it does not. */
    needsAddress: boolean;
    canPay: boolean;
    /** Read the document again every few seconds: a payment's result is on its way. */
    poll: boolean;
}

function phaseOf(invoice: PublicSalesInvoice, outcome: SalesInvoiceOutcome | null): SalesInvoiceViewState["phase"] {
    if (invoice.state === "open") {
        return outcome?.kind === "pending" && outcome.asOf === invoice.server_time ? "paying" : "payable";
    }
    /** The API never serves a draft; should one appear, it reads as a document nobody can pay. */
    return invoice.state === "draft" ? "cancelled" : invoice.state;
}

function bannerOf(
    phase: SalesInvoiceViewState["phase"],
    invoice: PublicSalesInvoice,
    returned: SalesInvoiceReturn,
    outcome: SalesInvoiceOutcome | null,
): SalesInvoiceBanner | null {
    /** Continuing a payment can be refused too, and the click must not go unanswered. */
    if (phase === "paying" && outcome?.kind === "refused") return { kind: "refused", message: outcome.message };
    if (phase === "paying") return { kind: "pending", returned: returned.payment !== null && outcome === null };
    if (phase !== "payable") return null;
    if (outcome?.kind === "changed") return { kind: "changed" };
    if (outcome?.kind === "init_failed") return { kind: "failed", at: "start", reason: outcome.reason };
    if (outcome?.kind === "refused") return { kind: "refused", message: outcome.message };
    if (returned.payment === "failed") {
        return { kind: "failed", at: "payment", reason: returned.reason ?? invoice.last_payment?.reason ?? null };
    }
    /** Came back "pending", and the check has since ended without a payment. */
    if (returned.payment === "pending") return { kind: "failed", at: "payment", reason: invoice.last_payment?.reason ?? null };
    return null;
}

/**
 * Everything the pay page decides from the document, the gateway's return and the last pay click
 * (docs/invoices.md §7.3), in one place for both templates. The API's document always wins: a banner from
 * the address bar or an earlier click never outlives the state it described.
 */
export function salesInvoiceViewState(
    invoice: PublicSalesInvoice,
    returned: SalesInvoiceReturn,
    outcome: SalesInvoiceOutcome | null,
): SalesInvoiceViewState {
    const phase = phaseOf(invoice, outcome);
    const flagged = invoice.lines.filter((line) => line.issue === "unavailable").map(({ id, name }) => ({ id, name }));
    /** A stock block belongs to the version it was answered for: an edited document gets a fresh chance. */
    const blocked = outcome?.kind === "stock_blocked" && outcome.version === invoice.version ? outcome.lines : [];
    const gone = phase === "payable" ? [...flagged, ...blocked.filter((line) => !flagged.some(({ id }) => id === line.id))] : [];

    const needsAddress = phase === "payable" && invoice.requires_address && invoice.address === null;
    let blocker: SalesInvoiceViewState["blocker"] = null;
    if (phase === "payable") {
        if (gone.length > 0) blocker = "unavailable";
        else if (invoice.payment_methods.length === 0) blocker = "noGateway";
        else if (needsAddress) blocker = "address";
    }
    return {
        phase,
        banner: bannerOf(phase, invoice, returned, outcome),
        blocker,
        unavailable: { ids: gone.map((line) => line.id), name: gone[0]?.name ?? null },
        needsAddress,
        canPay: phase === "payable" && blocker === null,
        poll: phase === "paying",
    };
}
