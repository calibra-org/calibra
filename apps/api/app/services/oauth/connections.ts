import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import type { GrantAccess, GrantKind } from "#services/ai/grant_types";
import { ActorDirectory } from "#services/members/actor_directory";
import { redirectHost } from "#services/oauth/redirect_rule";
import type { AiConnectionSource } from "#transformers/ai_transformer";

/**
 * Loads what the "Connected AI apps" list shows for a page of grants (`docs/mcp.md` §4.3): the
 * client (the runtime role's readable columns only), the personal token's last four and expiry, and
 * the member's name. Three statements for any page size, on the caller's (request) transaction.
 */

export interface GrantListRow {
    id: number | string | bigint;
    kind: string;
    name: string;
    access: string;
    userId: number | string | bigint;
    clientId: number | string | bigint | null;
    createdAt: Date | { toJSDate(): Date };
    lastUsedAt: Date | { toJSDate(): Date };
    revokedAt: Date | { toJSDate(): Date } | null;
    revokeReason: string | null;
}

function toDate(value: Date | { toJSDate(): Date }): Date {
    return value instanceof Date ? value : value.toJSDate();
}

export async function connectionSources(
    client: QueryClientContract,
    tenantId: number,
    grants: readonly GrantListRow[],
): Promise<AiConnectionSource[]> {
    if (grants.length === 0) return [];
    const clientIds = [
        ...new Set(
            grants
                .map((g) => g.clientId)
                .filter((id) => id !== null)
                .map(String),
        ),
    ];
    const personalIds = grants.filter((g) => g.kind === "personal").map((g) => String(g.id));
    const clients = clientIds.length
        ? ((await client
              .from("oauth_clients")
              .whereIn("id", clientIds)
              .select("id", "client_name", "redirect_uris", "verified")) as Array<{
              id: number | string;
              client_name: string;
              redirect_uris: unknown;
              verified: boolean;
          }>)
        : [];
    const tokens = personalIds.length
        ? ((await client
              .from("mcp_personal_tokens")
              .where("tenant_id", tenantId)
              .whereIn("grant_id", personalIds)
              .select("grant_id", "last_four", "expires_at")) as Array<{
              grant_id: number | string;
              last_four: string;
              expires_at: Date | null;
          }>)
        : [];
    const labels = await ActorDirectory.labels(
        tenantId,
        grants.map((g) => Number(g.userId)),
        client,
    );
    const clientMap = new Map(clients.map((row) => [String(row.id), row]));
    const tokenMap = new Map(tokens.map((row) => [String(row.grant_id), row]));
    return grants.map((grant) => {
        const app = grant.clientId === null ? undefined : clientMap.get(String(grant.clientId));
        const uris = Array.isArray(app?.redirect_uris)
            ? (app.redirect_uris as unknown[]).filter((u): u is string => typeof u === "string")
            : [];
        const token = tokenMap.get(String(grant.id));
        return {
            id: Number(grant.id),
            kind: (grant.kind === "personal" ? "personal" : "oauth") as GrantKind,
            name: grant.name,
            access: (grant.access === "read_write" ? "read_write" : "read") as GrantAccess,
            userId: Number(grant.userId),
            memberName: labels.get(Number(grant.userId))?.label ?? null,
            createdAt: toDate(grant.createdAt),
            lastUsedAt: toDate(grant.lastUsedAt),
            revokedAt: grant.revokedAt === null ? null : toDate(grant.revokedAt),
            revokeReason: grant.revokeReason,
            client: app
                ? { name: app.client_name, redirectHost: uris[0] ? redirectHost(uris[0]) : "", verified: app.verified === true }
                : null,
            personal: token ? { lastFour: token.last_four, expiresAt: token.expires_at } : null,
        };
    });
}
