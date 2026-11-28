/**
 * Wire shapes for the lifecycle timeline and the impersonation (access) history. Rows come from raw
 * `postgres_admin` joins, so these take plain records. A null `actor` / `operator` means the system
 * (or an operator account that was since removed).
 */

function iso(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

export interface LifecycleEventRow {
    id: string | number;
    kind: string;
    from_status: string | null;
    to_status: string | null;
    reason_code: string | null;
    reason: string | null;
    metadata: Record<string, unknown> | null;
    occurred_at: Date | string;
    actor_id: string | number | null;
    actor_name: string | null;
}

export function toLifecycleEvent(row: LifecycleEventRow) {
    return {
        id: Number(row.id),
        kind: row.kind,
        from_status: row.from_status,
        to_status: row.to_status,
        reason_code: row.reason_code,
        reason: row.reason,
        metadata: row.metadata ?? {},
        actor: row.actor_id === null ? null : { id: Number(row.actor_id), name: row.actor_name ?? "" },
        occurred_at: iso(row.occurred_at) as string,
    };
}

export interface ImpersonationRow {
    id: string | number;
    reason: string | null;
    ip_address: string | null;
    started_at: Date | string;
    ended_at: Date | string | null;
    operator_id: string | number | null;
    operator_name: string | null;
    target_id: string | number | null;
    target_email: string | null;
}

export function toImpersonationEvent(row: ImpersonationRow) {
    return {
        id: Number(row.id),
        operator: row.operator_id === null ? null : { id: Number(row.operator_id), name: row.operator_name ?? "" },
        target_user: row.target_id === null ? null : { id: Number(row.target_id), email: row.target_email },
        reason: row.reason,
        ip_address: row.ip_address,
        started_at: iso(row.started_at) as string,
        ended_at: iso(row.ended_at),
    };
}
