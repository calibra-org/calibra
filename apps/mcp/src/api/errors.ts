import type { GrantAccess, GrantKind, MemberRole, StaffMode } from "../auth/introspection_types";
import type { ToolErrorCode, ToolErrorPayload } from "../tools/types";

/**
 * Tool errors (`docs/mcp.md` §6.6): the API's answer mapped to a stable `code`, a fixed English
 * `fix` for the model, and the API's localized `message` passed through. Protocol errors (unknown
 * tool, schema-invalid input) stay JSON-RPC errors and never come through here.
 */

/** A refusal a tool handler throws; the tool wrapper turns it into an `isError` result. */
export class ToolError extends Error {
    readonly payload: ToolErrorPayload;
    /**
     * The API's own error code when the error came from an API answer (`E_MCP_PLAN_OP_USED`, …).
     * Internal: never part of the payload the model sees; the apply engine branches on it.
     */
    apiCode?: string;

    constructor(payload: ToolErrorPayload) {
        super(payload.message);
        this.name = "ToolError";
        this.payload = payload;
    }
}

/**
 * The client must re-authenticate (the API answered 401 for this grant) or step up to read-write
 * (`E_MCP_READ_ONLY` on a read grant): the HTTP layer answers the MCP request with a bearer
 * challenge instead of a tool result, because only an HTTP 401 / 403 starts sign-in in hosts.
 */
export class AuthChallenge extends Error {
    readonly kind: "reauth" | "insufficient_scope";

    constructor(kind: "reauth" | "insufficient_scope") {
        super(kind === "reauth" ? "The connection must sign in again." : "The connection needs read-write access.");
        this.name = "AuthChallenge";
        this.kind = kind;
    }
}

/** The fixed `fix` text per code. `{x}` placeholders are filled by {@link toolError}. */
export const FIX: Readonly<Record<ToolErrorCode, string>> = {
    ROLE_REQUIRED: "Your role cannot do this. Ask a shop {required} or use the dashboard.",
    READ_ONLY: "This connection is read-only. Ask the shop owner for read-write access, or use the dashboard.",
    NOT_AVAILABLE_OVER_AI: "This action is only available in the Raayti dashboard.",
    AI_DISABLED: "The shop owner turned AI access off.",
    SHOP_UNAVAILABLE: "The connection lost access to this shop. Reconnect.",
    NOT_FOUND: "Check the id; use the matching search tool.",
    BUDGET_EXCEEDED: "Over the daily limit; do it in the dashboard.",
    PLAN_INVALID: "Run the preview again.",
    IN_PROGRESS: "The same request is still running; check again shortly.",
    STALE: "Someone changed it; read it again and reapply.",
    INVALID_INPUT: "Fix the named field and call the tool again.",
    FIELD_NOT_ALLOWED: "This field can only be set in the dashboard.",
    LOCKED: "{name} is editing; try later.",
    RATE_LIMITED: "Too many requests; wait {retry_after}s.",
    UPSTREAM_ERROR: "Raayti had a problem; retry once.",
    AMBIGUOUS: "Pick one of candidates and pass its id.",
    PHASE_2: "This is not available over AI yet; use the dashboard.",
    INVALID_MONEY: "Give the amount as a whole number of Rial, or Toman with at most one decimal place.",
    CURSOR_MISMATCH: "The cursor belongs to a different search; repeat the search without a cursor.",
};

/** The `fix` for DLP refusals of shopper-visible text. */
export const DLP_FIX = "Remove phone numbers, emails and outside links from shop text.";

/**
 * `E_MCP_FIELD_FORBIDDEN` reasons that come from the shopper-text DLP check (`dlp.ts`); other
 * reasons (a paid order's address, a tracking-number pattern) are plain field refusals.
 */
const DLP_REASONS: ReadonlySet<string> = new Set(["phone", "email", "national_id", "url", "dlp"]);

/** Codes a retry may fix without changing anything. */
const RETRYABLE: ReadonlySet<ToolErrorCode> = new Set(["IN_PROGRESS", "LOCKED", "RATE_LIMITED", "UPSTREAM_ERROR"]);

function fill(template: string, values: Readonly<Record<string, string | number | undefined>>): string {
    return template.replace(/\{(\w+)\}/g, (whole, key: string) => {
        const value = values[key];
        return value === undefined ? whole : String(value);
    });
}

/** Build a {@link ToolError} for `code` with the fixed `fix` (placeholders from `vars`). */
export function toolError(
    code: ToolErrorCode,
    message: string,
    extra: Partial<Omit<ToolErrorPayload, "code" | "message" | "retryable">> & {
        vars?: Record<string, string | number | undefined>;
    } = {},
): ToolError {
    const { vars, fix, ...rest } = extra;
    return new ToolError({
        code,
        message,
        fix: fix ?? fill(FIX[code], vars ?? {}),
        retryable: RETRYABLE.has(code),
        ...rest,
    });
}

/** One entry of the API's `{ errors: [...] }` envelope (meta sits beside `code`). */
interface ApiErrorEntry {
    message?: unknown;
    code?: unknown;
    field?: unknown;
    rule?: unknown;
    [key: string]: unknown;
}

function firstError(body: unknown): ApiErrorEntry | null {
    if (typeof body !== "object" || body === null) return null;
    const errors = (body as { errors?: unknown }).errors;
    if (Array.isArray(errors) && errors.length > 0 && typeof errors[0] === "object" && errors[0] !== null) {
        return errors[0] as ApiErrorEntry;
    }
    const direct = body as ApiErrorEntry;
    return typeof direct.code === "string" || typeof direct.message === "string" ? direct : null;
}

function str(value: unknown): string | undefined {
    return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * The first document issues of a 422 (a post body's `E_POST_INVALID` carries `[{ code, path }]`), as
 * `content.3.attrs.media_id (E_POST_MEDIA_NOT_FOUND)`, so the model can find what to fix.
 */
function issueList(value: unknown): string | undefined {
    if (!Array.isArray(value)) return undefined;
    const issues = value
        .slice(0, 5)
        .map((issue) => {
            const row = typeof issue === "object" && issue !== null ? (issue as ApiErrorEntry) : {};
            const code = str(row.code);
            if (code === undefined) return null;
            const path = typeof row.path === "string" ? row.path : "";
            return `${path === "" ? "the root" : path} (${code})`;
        })
        .filter((issue): issue is string => issue !== null);
    if (issues.length === 0) return undefined;
    const more = value.length - Math.min(value.length, 5);
    return more > 0 ? `${issues.join(", ")} and ${more} more` : issues.join(", ");
}

function role(value: unknown): MemberRole | undefined {
    return value === "owner" || value === "admin" || value === "staff" ? value : undefined;
}

/** What the API answered, as the mapper needs it. */
export interface ApiFailure {
    status: number;
    body: unknown;
    retryAfter?: number;
}

/** Context the mapper uses to pick between a tool error and an HTTP challenge. */
export interface MapContext {
    /** The grant's effective access. */
    access: GrantAccess;
    /**
     * Whether re-consent could raise a read grant to read-write ({@link canStepUp}). Without it a
     * read-only refusal is a tool error, never a scope challenge the client would loop on.
     */
    stepUp?: boolean;
    /** An `admin_url` to attach to dashboard-only refusals. */
    adminUrl?: string;
}

/**
 * Whether an `insufficient_scope` challenge can help this grant: an OAuth grant whose read access is
 * its own choice. A personal token cannot re-consent, and a staff member's access capped by the shop's
 * staff mode stays read whatever they consent to, so both get the read-only tool error instead.
 */
export function canStepUp(grant: {
    kind: GrantKind;
    access: GrantAccess;
    role: MemberRole;
    policy: { staffMode: StaffMode };
}): boolean {
    if (grant.kind !== "oauth" || grant.access !== "read") return false;
    return !(grant.role === "staff" && grant.policy.staffMode !== "read_write");
}

/**
 * Map an API failure to a {@link ToolError}, or throw an {@link AuthChallenge} when the right answer
 * is an HTTP challenge (401 re-auth; `E_MCP_READ_ONLY` on a read grant).
 */
export function mapApiError(failure: ApiFailure, context: MapContext): ToolError {
    const error = mapFailure(failure, context);
    error.apiCode = str(firstError(failure.body)?.code);
    return error;
}

function mapFailure(failure: ApiFailure, context: MapContext): ToolError {
    const entry = firstError(failure.body);
    const code = str(entry?.code);
    const message = str(entry?.message) ?? `Raayti answered HTTP ${failure.status}.`;
    const status = failure.status;

    if (status === 401) throw new AuthChallenge("reauth");

    if (status === 403) return mapForbidden(code, message, entry, context);

    if (status === 404) {
        if (code === "E_TENANT_NOT_FOUND") return toolError("SHOP_UNAVAILABLE", message);
        if (code === "E_ROUTE_NOT_FOUND") return toolError("NOT_AVAILABLE_OVER_AI", message, { admin_url: context.adminUrl });
        return toolError("NOT_FOUND", message);
    }

    if (status === 409) return mapConflict(code, message, entry);

    if (status === 410) {
        if (code === "E_MCP_PLAN_EXPIRED") return toolError("PLAN_INVALID", message);
        return toolError("NOT_FOUND", message);
    }

    if (status === 422) {
        if (code === "E_MCP_FIELD_FORBIDDEN") {
            const reason = str(entry?.reason);
            if (reason === "phase_2")
                return toolError("PHASE_2", message, { field: str(entry?.field), admin_url: context.adminUrl });
            return toolError("FIELD_NOT_ALLOWED", message, {
                field: str(entry?.field),
                admin_url: context.adminUrl,
                fix: reason !== undefined && DLP_REASONS.has(reason) ? `${FIX.FIELD_NOT_ALLOWED} ${DLP_FIX}` : undefined,
            });
        }
        const field = str(entry?.field);
        const issues = issueList(entry?.issues);
        return toolError("INVALID_INPUT", message, {
            field,
            fix:
                issues !== undefined
                    ? `Fix the document at ${issues} and call the tool again.`
                    : field === undefined
                      ? undefined
                      : `Fix \`${field}\` and call the tool again.`,
        });
    }

    if (status === 423) {
        const holder = entry?.holder as { name?: unknown } | undefined;
        const name = str(entry?.locked_by) ?? str(holder?.name) ?? str(entry?.name) ?? "Someone";
        return toolError("LOCKED", message, { vars: { name } });
    }

    if (status === 429) {
        return toolError("RATE_LIMITED", message, { vars: { retry_after: failure.retryAfter ?? 60 } });
    }

    if (status === 501 && code === "E_NOT_IMPLEMENTED") {
        return toolError("NOT_AVAILABLE_OVER_AI", message, { admin_url: context.adminUrl });
    }

    if (status >= 400 && status < 500) return toolError("INVALID_INPUT", message);
    return toolError("UPSTREAM_ERROR", message);
}

function mapForbidden(code: string | undefined, message: string, entry: ApiErrorEntry | null, context: MapContext): ToolError {
    if (code === "E_ROLE_REQUIRED") {
        const required = role(entry?.required);
        return toolError("ROLE_REQUIRED", message, { required_role: required, vars: { required: required ?? "admin" } });
    }
    if (code === "E_MCP_READ_ONLY") {
        if (context.access === "read" && context.stepUp === true) throw new AuthChallenge("insufficient_scope");
        return toolError("READ_ONLY", message, { required_access: "read_write", admin_url: context.adminUrl });
    }
    if (code === "E_AI_DISABLED" || code === "E_AI_STAFF_ACCESS") return toolError("AI_DISABLED", message);
    return toolError("NOT_AVAILABLE_OVER_AI", message, { admin_url: context.adminUrl });
}

function mapConflict(code: string | undefined, message: string, entry: ApiErrorEntry | null): ToolError {
    if (code === "E_AI_BUDGET_EXCEEDED") {
        const approvable = entry?.approvable === true;
        return toolError("BUDGET_EXCEEDED", message, {
            field: str(entry?.metric),
            approvable,
            fix: approvable ? "Over a daily limit; this change needs approval in the dashboard." : undefined,
        });
    }
    if (code === "E_MCP_PLAN_REQUIRED") {
        const hint = str(entry?.hint);
        return toolError("PLAN_INVALID", message, {
            fix: hint === undefined ? "This change needs a preview first." : `This change needs a preview first; use ${hint}.`,
        });
    }
    if (code !== undefined && code.startsWith("E_MCP_PLAN_")) return toolError("PLAN_INVALID", message);
    if (code === "E_IDEMPOTENCY_IN_FLIGHT") return toolError("IN_PROGRESS", message);
    if (code === "E_IDEMPOTENCY_MISMATCH") {
        return toolError("INVALID_INPUT", message, { fix: "Use a new request_id for a different change." });
    }
    if (code === "product_concurrent_edit" || code === "E_PRODUCT_CONCURRENT_EDIT") return toolError("STALE", message);
    if (code === "E_SALES_INVOICE_VERSION_CONFLICT") return toolError("STALE", message);
    if (code === "E_COMPOSER_STALE" || code === "E_POST_STALE") {
        return toolError("STALE", message, {
            fix: "The draft changed; read it again with draft_get and pass its revision as base_revision.",
        });
    }
    return toolError("INVALID_INPUT", message);
}
