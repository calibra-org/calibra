"use server";

import { toEnglishDigits } from "@raayti/shared/digits";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import {
    LEAD_FIELDS,
    LEAD_FLASH_COOKIE,
    type LeadState,
    type LeadStatus,
    encodeLeadFlash,
    readLeadRef,
} from "#/components/lead/lead-state";
import { normalizeIranianMobile, readMaskedPhone } from "#/lib/phone";
import { routes } from "#/lib/routes";

/** How long the action waits for the API before showing the "down" copy. */
const API_TIMEOUT_MS = 6000;

/**
 * Where this server reaches the API. In production it is the API's address on the internal `edge`
 * network (port 3333 of the `api` service, deploy/compose.yaml, P7): the public `api.` host answers
 * `/api/v1/leads` 404 on purpose, so only this server can post leads. Without it (a local
 * `pnpm dev:marketing` with no API) every submit answers "down", which is the honest state.
 */
function apiBase(): string | null {
    const base = process.env.API_BASE_URL?.trim();
    return base ? base.replace(/\/+$/, "") : null;
}

/**
 * What the API is told about the browser (the caller contract in `apps/api/AGENTS.md`): its IP as
 * `X-Forwarded-For`, read only from `X-Real-IP`, which the edge overwrites on every request (copied
 * from `apps/admin/src/lib/api-origin.ts` `clientIpHeaders`; a client-sent `X-Forwarded-For` is never
 * passed on), and its user agent as `X-Client-User-Agent`, so `ua_hash` is not the constant Node UA.
 */
function clientHeaders(incoming: Headers): Record<string, string> {
    const out: Record<string, string> = {};
    const ip = incoming.get("x-real-ip")?.trim();
    if (ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip)) out["x-forwarded-for"] = ip;
    const ua = incoming.get("user-agent")?.slice(0, 400);
    if (ua) out["x-client-user-agent"] = ua;
    return out;
}

/** A form value as a trimmed string, or `null` when absent or empty. */
function field(form: FormData, name: string): string | null {
    const value = form.get(name);
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
}

/** POSTs the lead and maps the answer to a {@link LeadState}. Never throws. */
async function send(form: FormData, phone: string): Promise<LeadState> {
    const base = apiBase();
    if (!base) return { status: "down" };

    const startedAt = Number(field(form, LEAD_FIELDS.startedAt));
    const body = {
        phone,
        shop_name: field(form, LEAD_FIELDS.shop)?.slice(0, 120) ?? null,
        ref: readLeadRef(field(form, LEAD_FIELDS.ref)),
        website: field(form, LEAD_FIELDS.website)?.slice(0, 500) ?? null,
        form_started_at: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null,
    };

    try {
        const response = await fetch(`${base}/api/v1/leads`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                accept: "application/json",
                "accept-language": "fa",
                ...clientHeaders(await headers()),
            },
            body: JSON.stringify(body),
            cache: "no-store",
            signal: AbortSignal.timeout(API_TIMEOUT_MS),
        });
        if (response.status === 422) return { status: "invalid" };
        if (!response.ok) return { status: "down" };
        const json = (await response.json().catch(() => null)) as { data?: { phone_masked?: string } } | null;
        return { status: "ok", masked: readMaskedPhone(json?.data?.phone_masked) ?? undefined };
    } catch {
        return { status: "down" };
    }
}

/** `/start?s=…&m=…`: the result page a submit without JavaScript lands on. */
function resultPath(state: LeadState): string {
    const search: Record<string, string | undefined> = { s: state.status };
    /** Latin digits keep the URL readable; `/start` shows them in Persian again. */
    if (state.status === "ok" && state.masked) search.m = toEnglishDigits(state.masked);
    return routes.start.generate(undefined, search);
}

/**
 * The lead form's server action (PLAN P5.9). It checks the number locally first (an obvious typo
 * costs no round trip and no API budget), then posts it to `POST /api/v1/leads`.
 *
 * Two callers, one action:
 * - With JavaScript the island sends `js=1` and renders the returned state in place (inline, or in
 *   the dialog), its message announced through the form's `aria-live` region.
 * - Without it the browser posts the form natively; the action answers with a 303 to `/start`
 *   (post/redirect/get), so a refresh there never resubmits. `/` is prerendered and cannot read a
 *   query, which is why the result has its own small dynamic page.
 */
export async function submitLead(_previous: LeadState, form: FormData): Promise<LeadState> {
    const phone = normalizeIranianMobile(field(form, LEAD_FIELDS.phone));
    const state: LeadState = phone ? await send(form, phone) : { status: "invalid" satisfies LeadStatus };
    if (field(form, LEAD_FIELDS.js) === "1") return state;
    if (state.status !== "ok") await keepValues(form);
    redirect(resultPath(state));
}

/**
 * After a failed native submit, the typed values ride to `/start` in a one-minute, `httpOnly` flash
 * cookie (never in the address, where a number would land in history and logs), so the visitor
 * fixes the number instead of retyping it. Capped as the fields are; `/start` reads it only with
 * `?s=invalid` or `?s=down`.
 */
async function keepValues(form: FormData) {
    const value = encodeLeadFlash({
        phone: field(form, LEAD_FIELDS.phone) ?? undefined,
        shop: field(form, LEAD_FIELDS.shop) ?? undefined,
    });
    if (!value) return;
    (await cookies()).set(LEAD_FLASH_COOKIE, value, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60,
    });
}
