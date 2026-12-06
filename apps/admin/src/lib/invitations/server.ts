import "server-only";
import { type AdminSchemas, BackendError } from "@raayti/sdk";
import { cookies } from "next/headers";

import { bearerApiServer, staffAuthApiServer } from "#/lib/api";
import { INVITE_COOKIE } from "#/lib/cookie-names";

import { INVITATION_TOKEN_RE, type LookupResult, lookupFailure } from "./arrival";

export type PendingInvitation = AdminSchemas["schemas"]["PendingInvitation"];

/** The invite token parked in the short-lived cookie by `/invite/<token>`, if well formed. */
export async function getInviteToken(): Promise<string | null> {
    const value = (await cookies()).get(INVITE_COOKIE)?.value;
    return typeof value === "string" && INVITATION_TOKEN_RE.test(value) ? value : null;
}

/** `POST /staff/invitations/lookup` for the parked token (public, no bearer); see {@link LookupResult}. */
export async function lookupInvitation(locale: string): Promise<LookupResult> {
    const token = await getInviteToken();
    if (token === null) return { kind: "notFound" };
    try {
        const api = await staffAuthApiServer(locale);
        const { data } = await api.admin.POST("/api/v1/staff/invitations/lookup", { body: { token } });
        return data?.data ? { kind: "live", invitation: data.data } : { kind: "notFound" };
    } catch (err) {
        if (err instanceof BackendError) {
            const code = (err.body as { errors?: Array<{ code?: string }> } | undefined)?.errors?.[0]?.code ?? null;
            const result = lookupFailure(err.status, code);
            if (result !== null) return result;
        }
        throw err;
    }
}

/** `GET /staff/invitations`: invitations to the account's verified email (empty while unverified). */
export async function pendingInvitations(
    token: string,
    locale: string,
): Promise<{ items: PendingInvitation[]; emailUnverified: boolean }> {
    try {
        const api = bearerApiServer({ token, locale });
        const { data } = await api.admin.GET("/api/v1/staff/invitations", {});
        return { items: data?.data ?? [], emailUnverified: data?.meta.email_unverified ?? false };
    } catch {
        return { items: [], emailUnverified: false };
    }
}
