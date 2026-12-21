import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

import type { AiBudgetMetric } from "#services/ai/policy_defaults";

/**
 * Every refusal of the MCP surface and the AI features (`docs/mcp.md` §4.10): grant requests, plans,
 * the AI policy, consent, personal tokens, idempotency and media URL import. One class, so each code
 * has one status and one wording, like `TeamError`.
 *
 * Self-handles to the shared `{ errors: [{ message, code, ...meta }] }` envelope (meta members sit
 * beside `code`, as `required` does on `E_ROLE_REQUIRED`). The message is read from
 * `messages.errors.ai.<CODE>` in the request locale with `meta` as the interpolation values, and
 * falls back to the English text given here.
 */
export class AiError extends Exception {
    declare code: string;
    declare status: number;
    readonly meta: Record<string, unknown>;

    constructor(status: number, code: string, message: string, meta: Record<string, unknown> = {}) {
        super(message, { status, code });
        this.meta = meta;
    }

    async handle(error: this, ctx: HttpContext) {
        const key = `messages.errors.ai.${error.code}`;
        const message = ctx.i18n?.hasMessage(key) ? ctx.i18n.t(key, error.meta) : error.message;
        return ctx.response.status(error.status).json({ errors: [{ message, code: error.code, ...error.meta }] });
    }

    /** Every code is an expected answer (a stub's 501 included); nothing to report. */
    report() {}
}

/** `meta` of `E_AI_BUDGET_EXCEEDED`. */
export interface BudgetExceededMeta {
    metric: AiBudgetMetric;
    limit: number;
    used: number;
    attempted: number;
    approvable: boolean;
    hint?: string;
}

/** Every AI / MCP error code with its status (§4.10). */
export const AI_ERROR_STATUS = {
    E_MCP_ROUTE_FORBIDDEN: 403,
    E_MCP_READ_ONLY: 403,
    E_MCP_FIELD_FORBIDDEN: 422,
    E_MCP_DRAFT_ONLY: 403,
    E_MCP_PLAN_REQUIRED: 409,
    E_MCP_PLAN_STATE: 409,
    E_MCP_PLAN_EXPIRED: 410,
    E_MCP_PLAN_MISMATCH: 409,
    E_MCP_PLAN_OP_USED: 409,
    E_MCP_PLAN_LIMIT: 409,
    E_MCP_PLAN_NOT_NEEDED: 409,
    E_MCP_GRANT_REVOKED: 401,
    E_AI_DISABLED: 403,
    E_AI_STAFF_ACCESS: 403,
    E_AI_ACCESS_ABOVE_REQUEST: 403,
    E_AI_UNVERIFIED_CLIENT: 403,
    E_AI_BUDGET_EXCEEDED: 409,
    E_AI_TOKEN_LIMIT: 409,
    E_IDEMPOTENCY_MISMATCH: 409,
    E_IDEMPOTENCY_IN_FLIGHT: 409,
    E_OAUTH_REQUEST_NOT_FOUND: 404,
    E_OAUTH_REQUEST_EXPIRED: 410,
    E_OAUTH_REQUEST_USED: 409,
    E_MEDIA_IMPORT_FETCH: 422,
    E_MEDIA_IMPORT_TYPE: 422,
    E_MEDIA_IMPORT_SIZE: 422,
    E_MEDIA_IMPORT_HOST: 422,
    E_ROUTE_NOT_FOUND: 404,
    E_NOT_IMPLEMENTED: 501,
} as const;
export type AiErrorCode = keyof typeof AI_ERROR_STATUS;

function make(code: AiErrorCode, message: string, meta: Record<string, unknown> = {}): AiError {
    return new AiError(AI_ERROR_STATUS[code], code, message, meta);
}

/** The refusals, one factory per code. */
export const AiErrors = {
    routeForbidden: () => make("E_MCP_ROUTE_FORBIDDEN", "This action is not available over AI apps."),
    readOnly: () =>
        make("E_MCP_READ_ONLY", "This connection is read-only.", {
            required_access: "read_write",
        }),
    fieldForbidden: (field: string, reason?: string) =>
        make(
            "E_MCP_FIELD_FORBIDDEN",
            "This field can only be set in the dashboard.",
            reason === undefined ? { field } : { field, reason },
        ),
    /** A grant writes drafts only: the target is no longer a draft (sales invoices, `docs/invoices.md` §5.5). */
    draftOnly: () => make("E_MCP_DRAFT_ONLY", "AI apps can only change drafts; a person sends and edits sent documents."),
    planRequired: (hint?: string) =>
        make("E_MCP_PLAN_REQUIRED", "This change needs a preview first.", hint === undefined ? {} : { hint }),
    planState: (status?: string, extra: Record<string, unknown> = {}) =>
        make("E_MCP_PLAN_STATE", "The plan is not in a state that allows this.", {
            ...(status === undefined ? {} : { status }),
            ...extra,
        }),
    planExpired: () => make("E_MCP_PLAN_EXPIRED", "The plan has expired."),
    planMismatch: () => make("E_MCP_PLAN_MISMATCH", "The request does not match the planned operation."),
    planOpUsed: () => make("E_MCP_PLAN_OP_USED", "This planned operation was already applied."),
    planLimit: () => make("E_MCP_PLAN_LIMIT", "Too many open plans on this connection."),
    planNotNeeded: () => make("E_MCP_PLAN_NOT_NEEDED", "The change is within the budget now; apply it directly."),
    grantRevoked: () => make("E_MCP_GRANT_REVOKED", "This connection was revoked or has expired."),
    disabled: () => make("E_AI_DISABLED", "The shop owner turned AI access off."),
    staffAccess: () => make("E_AI_STAFF_ACCESS", "The shop owner does not allow this for staff."),
    accessAboveRequest: () => make("E_AI_ACCESS_ABOVE_REQUEST", "The app did not ask for this much access."),
    unverifiedClient: () => make("E_AI_UNVERIFIED_CLIENT", "Unverified apps are not allowed for your role in this shop."),
    budgetExceeded: (meta: BudgetExceededMeta) =>
        make("E_AI_BUDGET_EXCEEDED", "This is over the shop's AI limit for today.", { ...meta }),
    tokenLimit: (max: number) => make("E_AI_TOKEN_LIMIT", "You have too many personal tokens in this shop.", { max }),
    idempotencyMismatch: () => make("E_IDEMPOTENCY_MISMATCH", "This idempotency key was already used with a different request."),
    idempotencyInFlight: () => make("E_IDEMPOTENCY_IN_FLIGHT", "The same request is still running."),
    oauthRequestNotFound: () => make("E_OAUTH_REQUEST_NOT_FOUND", "This connection request was not found."),
    oauthRequestExpired: () => make("E_OAUTH_REQUEST_EXPIRED", "This connection request has expired."),
    oauthRequestUsed: () => make("E_OAUTH_REQUEST_USED", "This connection request was already answered."),
    mediaImportFetch: () => make("E_MEDIA_IMPORT_FETCH", "The image could not be downloaded.", { field: "url" }),
    mediaImportType: () => make("E_MEDIA_IMPORT_TYPE", "The address is not a supported image.", { field: "url" }),
    mediaImportSize: () => make("E_MEDIA_IMPORT_SIZE", "The image is too large.", { field: "url" }),
    mediaImportHost: () => make("E_MEDIA_IMPORT_HOST", "Images cannot be imported from this address.", { field: "url" }),
    /** `mcp: "only"` route reached without a grant: the same bytes as an unknown route. */
    routeNotFound: () => make("E_ROUTE_NOT_FOUND", "Not found"),
    /** A registered MCP route whose body is not built yet (wave-1 stubs). */
    notImplemented: (what: string) => make("E_NOT_IMPLEMENTED", "Not implemented yet.", { feature: what }),
};
