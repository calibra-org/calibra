import { randomUUID } from "node:crypto";

import { idpayProvider } from "#services/payments/providers/idpay_provider";
import { nextpayProvider } from "#services/payments/providers/nextpay_provider";
import { payirProvider } from "#services/payments/providers/payir_provider";
import { zarinpalProvider } from "#services/payments/providers/zarinpal_provider";
import { zibalProvider } from "#services/payments/providers/zibal_provider";
import { createPspHttpClient } from "#services/payments/psp_http";
import type { PspHttpClient } from "#services/payments/psp_http";
import type { PspAmountUnit, PspCallContext, PspProvider, PspSettings } from "#services/payments/psp_provider";

/** PSPs `payments:sandbox-check` knows how to drive. */
export const SANDBOX_CHECK_CODES = ["zarinpal", "zibal", "payir", "idpay", "nextpay"] as const;
export type SandboxCheckCode = (typeof SANDBOX_CHECK_CODES)[number];

/** One HTTP exchange as it went over the wire (secrets are kept — sandbox credentials only). */
export interface SandboxExchange {
    step: string;
    method: "POST" | "GET";
    url: string;
    request?: unknown;
    status?: number;
    location?: string | null;
    response?: unknown;
    error?: string;
}

export interface SandboxStepResult {
    step: string;
    ok: boolean;
    detail: string;
}

export interface SandboxCheckReport {
    code: SandboxCheckCode;
    /** `passed` — every expectation held; `failed` — the PSP answered but our mapping disagreed;
     * `blocked` — the PSP could not be reached or needs a manual / credentialed step. */
    outcome: "passed" | "failed" | "blocked";
    steps: SandboxStepResult[];
    exchanges: SandboxExchange[];
}

export interface SandboxCheckOptions {
    code: SandboxCheckCode;
    /** Amount in the provider unit (default 15 000 rial / 1 500 toman). */
    amount?: number;
    amountUnit?: PspAmountUnit;
    /** `success` pays on the hosted page, `cancel` presses cancel. */
    outcome?: "success" | "cancel";
    /** Also refund (Zarinpal: `reverse.json`) after a successful verify. */
    refund?: boolean;
    /** Merchant API key for PSPs without a public sandbox key (IDPay, NextPay). */
    apiKey?: string;
    callbackUrl?: string;
}

/** Records every PSP call the provider makes so the report shows the raw wire traffic. */
function recordingHttp(provider: string, exchanges: SandboxExchange[], step: () => string): PspHttpClient {
    const inner = createPspHttpClient({ provider, timeoutMs: 20_000, retries: 0 });
    return {
        async postJson(url, body, options) {
            const entry: SandboxExchange = { step: step(), method: "POST", url, request: body };
            exchanges.push(entry);
            try {
                const response = await inner.postJson(url, body, options);
                entry.status = response.status;
                entry.response = response.body;
                return response;
            } catch (error) {
                entry.error = (error as Error).message;
                throw error;
            }
        },
    };
}

function settingsFor(options: SandboxCheckOptions): PspSettings | { blocked: string } {
    const unit = options.amountUnit ? { amount_unit: options.amountUnit } : {};
    switch (options.code) {
        case "zarinpal":
            return { sandbox: true, merchant_id: randomUUID(), ...unit };
        case "zibal":
            return { sandbox: true };
        case "payir":
            return { sandbox: true };
        case "idpay":
            return options.apiKey
                ? { sandbox: true, api_key: options.apiKey }
                : { blocked: "IDPay has no public sandbox key — pass --api-key" };
        case "nextpay":
            return options.apiKey
                ? { api_key: options.apiKey, ...unit }
                : { blocked: "NextPay has no sandbox; a real --api-key moves real money" };
    }
}

const PROVIDERS: Record<SandboxCheckCode, PspProvider> = {
    zarinpal: zarinpalProvider,
    zibal: zibalProvider,
    payir: payirProvider,
    idpay: idpayProvider,
    nextpay: nextpayProvider,
};

/**
 * Drives the PSP's hosted page without a browser where the sandbox allows it: ZarinPal's sandbox
 * page and Zibal's test-merchant page are static HTML whose pay / cancel buttons are plain links
 * that 302 to the callback URL. Returns the callback URL, or `null` when the page can't be driven.
 */
async function completeHostedPage(
    code: SandboxCheckCode,
    redirectUrl: string,
    outcome: "success" | "cancel",
    exchanges: SandboxExchange[],
): Promise<string | null> {
    if (code !== "zarinpal" && code !== "zibal") return null;
    const headers = code === "zibal" ? { Referer: "https://example.com/" } : undefined;
    const page = await fetch(redirectUrl, { headers, signal: AbortSignal.timeout(20_000) });
    const html = await page.text();
    exchanges.push({
        step: "hosted_page",
        method: "GET",
        url: redirectUrl,
        status: page.status,
        response: `${html.length} bytes of HTML`,
    });
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));
    const link =
        code === "zarinpal"
            ? links.find((href) => href.includes(outcome === "success" ? "status=OK" : "status=NOK"))
            : links.find((href) => href.includes("/redirect/") && href.includes("cancel=1") === (outcome === "cancel"));
    if (!link) return null;
    const target = link.replace(/^http:/, "https:");
    const hop = await fetch(target, {
        redirect: "manual",
        headers: { Referer: redirectUrl },
        signal: AbortSignal.timeout(20_000),
    });
    const location = hop.headers.get("location");
    exchanges.push({ step: `hosted_page_${outcome}`, method: "GET", url: target, status: hop.status, location });
    return location;
}

/**
 * Real-network round trip against a PSP sandbox through the production provider classes:
 * create → hosted page (headless where possible) → parse callback → verify → verify again →
 * inquiry → optional refund. Every exchange is recorded verbatim. Opt-in only — never part of the
 * normal Japa suite (CI cannot reach these hosts); see `node ace payments:sandbox-check`.
 */
export async function runSandboxCheck(options: SandboxCheckOptions): Promise<SandboxCheckReport> {
    const exchanges: SandboxExchange[] = [];
    const steps: SandboxStepResult[] = [];
    const report = (outcome: SandboxCheckReport["outcome"]): SandboxCheckReport => ({
        code: options.code,
        outcome,
        steps,
        exchanges,
    });
    const expect = (step: string, ok: boolean, detail: string) => {
        steps.push({ step, ok, detail });
        return ok;
    };

    const provider = PROVIDERS[options.code];
    const settings = settingsFor(options);
    if ("blocked" in settings) {
        expect("credentials", false, String(settings.blocked));
        return report("blocked");
    }
    const unit = provider.amountUnit?.(settings) ?? provider.metadata.amountUnit;
    const amount = options.amount ?? (unit === "toman" ? 1_500 : 15_000);
    const outcome = options.outcome ?? "success";
    let current = "create";
    const ctx: PspCallContext = { settings, http: recordingHttp(options.code, exchanges, () => current) };
    const attemptRef = `sbx-${Date.now()}`;

    let created;
    try {
        created = await provider.createPayment(
            {
                amount,
                amountUnit: unit,
                callbackUrl: options.callbackUrl ?? "https://example.com/calibra-sandbox-callback",
                orderRef: attemptRef,
                attemptRef,
                description: "Calibra sandbox check",
                shopName: "Calibra",
            },
            ctx,
        );
    } catch (error) {
        expect("create", false, `transport: ${(error as Error).message}`);
        return report("blocked");
    }
    if (!expect("create", created.ok, created.ok ? `authority ${created.authority}` : `${created.code}: ${created.message}`)) {
        return report("failed");
    }
    if (!created.ok) return report("failed");

    let callbackUrl: string | null;
    try {
        callbackUrl = await completeHostedPage(options.code, created.redirectUrl, outcome, exchanges);
    } catch (error) {
        expect("hosted_page", false, `transport: ${(error as Error).message}`);
        return report("blocked");
    }
    if (!callbackUrl) {
        expect("hosted_page", false, `cannot drive ${created.redirectUrl} headlessly — open it in a browser`);
        return report("blocked");
    }
    const query = Object.fromEntries(new URL(callbackUrl).searchParams.entries());
    const parsed = provider.parseCallback({ method: "GET", query, body: {} }, settings);
    expect("callback_authority", parsed.authority === created.authority, `callback authority ${parsed.authority}`);
    expect(
        "callback_status",
        outcome === "success" ? parsed.status === "ok" : parsed.status !== "ok",
        `callback status ${parsed.status} (${callbackUrl})`,
    );

    current = "verify";
    const verify = await provider.verifyPayment({ authority: created.authority, amount, amountUnit: unit, attemptRef }, ctx);
    if (outcome === "cancel") {
        expect("verify", verify.status === "failed", `verify ${verify.status} (${verify.providerCode})`);
    } else {
        expect(
            "verify",
            verify.status === "paid" && Boolean(verify.referenceId),
            `verify ${verify.status} ref ${verify.referenceId} pan ${verify.cardPanMasked}`,
        );
        if (verify.amount !== undefined) expect("verify_amount", verify.amount === amount, `echoed amount ${verify.amount}`);
        current = "verify_again";
        const again = await provider.verifyPayment({ authority: created.authority, amount, amountUnit: unit, attemptRef }, ctx);
        expect(
            "verify_again",
            (again.status === "already_verified" || again.status === "paid") && again.referenceId === verify.referenceId,
            `verify again ${again.status} ref ${again.referenceId}`,
        );
    }

    if (provider.inquire) {
        current = "inquiry";
        const inquiry = await provider.inquire({ authority: created.authority, attemptRef }, ctx);
        const expected = outcome === "success" ? ["verified"] : ["failed", "pending"];
        expect("inquiry", expected.includes(inquiry.status), `inquiry ${inquiry.status} (${inquiry.providerCode})`);
    }

    if (options.refund && outcome === "success" && provider.refund) {
        current = "refund";
        const refund = await provider.refund(
            {
                authority: created.authority,
                referenceId: verify.referenceId ?? null,
                amount,
                amountUnit: unit,
                capturedAmount: amount,
                refundedAmount: 0,
                idempotencyKey: attemptRef,
            },
            ctx,
        );
        expect(
            "refund",
            refund.status === "refunded",
            `refund ${refund.status} ${refund.refundId ?? refund.errorCode ?? refund.providerCode}`,
        );
        current = "refund_again";
        const again = await provider.refund(
            {
                authority: created.authority,
                referenceId: verify.referenceId ?? null,
                amount,
                amountUnit: unit,
                capturedAmount: amount,
                refundedAmount: 0,
                idempotencyKey: attemptRef,
            },
            ctx,
        );
        expect(
            "refund_again_idempotent",
            again.status === "refunded",
            `retry ${again.status} ${again.refundId ?? again.providerCode}`,
        );
        if (provider.inquire) {
            current = "inquiry_after_refund";
            const inquiry = await provider.inquire({ authority: created.authority, attemptRef }, ctx);
            expect("inquiry_after_refund", inquiry.status === "reversed", `inquiry ${inquiry.status}`);
        }
    }

    return report(steps.every((step) => step.ok) ? "passed" : "failed");
}
