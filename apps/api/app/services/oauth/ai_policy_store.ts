import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { STAFF_MODES, type StaffMode, UNVERIFIED_CLIENT_MODES, type UnverifiedClientMode } from "#services/ai/grant_types";
import { AI_POLICY_DEFAULTS, type AiBudgetOverrides, type AiPolicyValues } from "#services/ai/policy_defaults";

/**
 * Reads the shops' AI policies (`ai_policies`, `docs/mcp.md` §3.4, §4.4). A shop without a row has
 * exactly `AI_POLICY_DEFAULTS`. Every read names the tenant, so it is correct on a request transaction
 * (RLS) and on `postgres_admin` (the tenant-less consent read).
 */

export interface StoredAiPolicy extends AiPolicyValues {
    /** Whether the shop has a row (false = all defaults). */
    stored: boolean;
    updatedAt: Date | null;
    updatedByUserId: number | null;
}

interface PolicyRow {
    tenant_id: number | string;
    enabled: boolean;
    staff_mode: string;
    self_approve: boolean;
    unverified_clients: string;
    media_import_hosts: unknown;
    budgets: unknown;
    updated_at: Date | null;
    updated_by_user_id: number | string | null;
}

function pick<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
    return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function defaults(): StoredAiPolicy {
    return {
        ...AI_POLICY_DEFAULTS,
        mediaImportHosts: [...AI_POLICY_DEFAULTS.mediaImportHosts],
        stored: false,
        updatedAt: null,
        updatedByUserId: null,
    };
}

function fromRow(row: PolicyRow): StoredAiPolicy {
    const hosts = Array.isArray(row.media_import_hosts)
        ? row.media_import_hosts.filter((host): host is string => typeof host === "string")
        : [];
    const budgets =
        row.budgets && typeof row.budgets === "object" && !Array.isArray(row.budgets) ? (row.budgets as AiBudgetOverrides) : null;
    return {
        enabled: row.enabled === true,
        staffMode: pick<StaffMode>(row.staff_mode, STAFF_MODES, AI_POLICY_DEFAULTS.staffMode),
        selfApprove: row.self_approve === true,
        unverifiedClients: pick<UnverifiedClientMode>(
            row.unverified_clients,
            UNVERIFIED_CLIENT_MODES,
            AI_POLICY_DEFAULTS.unverifiedClients,
        ),
        mediaImportHosts: hosts,
        budgets,
        stored: true,
        updatedAt: row.updated_at,
        updatedByUserId: row.updated_by_user_id === null ? null : Number(row.updated_by_user_id),
    };
}

/** The policy of one shop. */
export async function loadAiPolicy(client: QueryClientContract, tenantId: number | bigint): Promise<StoredAiPolicy> {
    const row = (await client.from("ai_policies").where("tenant_id", String(tenantId)).first()) as PolicyRow | null;
    return row ? fromRow(row) : defaults();
}

/** The policies of several shops, keyed by tenant id (defaults for shops without a row). */
export async function loadAiPolicies(
    client: QueryClientContract,
    tenantIds: readonly number[],
): Promise<Map<number, StoredAiPolicy>> {
    const out = new Map<number, StoredAiPolicy>();
    if (tenantIds.length === 0) return out;
    const rows = (await client.from("ai_policies").whereIn("tenant_id", tenantIds.map(String))) as PolicyRow[];
    for (const row of rows) out.set(Number(row.tenant_id), fromRow(row));
    for (const id of tenantIds) if (!out.has(id)) out.set(id, defaults());
    return out;
}
