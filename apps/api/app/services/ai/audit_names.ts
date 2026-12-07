/**
 * Names the MCP surface writes into the shop's audit log, its bell and the global security log
 * (`docs/mcp.md` §3.4, §4.2–§4.6, §7.8). Free strings in the tables; the constants keep every writer
 * and the activity reader on one spelling.
 */

/** `admin_audit_log.entity_kind` values of the AI features. */
export const AI_AUDIT_ENTITY_KINDS = {
    grant: "ai_grant",
    plan: "ai_plan",
    policy: "ai_policy",
} as const;

/** `admin_audit_log.action` values of the AI features. */
export const AI_AUDIT_ACTIONS = {
    connectionCreated: "ai.connection_created",
    connectionRevoked: "ai.connection_revoked",
    connectionsRevokedAll: "ai.connections_revoked_all",
    personalTokenCreated: "ai.personal_token_created",
    policyChanged: "ai.policy_changed",
    approvalRequested: "ai.approval_requested",
    approvalGranted: "ai.approval_granted",
    approvalDenied: "ai.approval_denied",
    planApplied: "ai.plan_applied",
    reviewReplyPublished: "ai.review_reply_published",
} as const;
export type AiAuditAction = (typeof AI_AUDIT_ACTIONS)[keyof typeof AI_AUDIT_ACTIONS];

/** `oauth_security_events.event` (mirrors `oauth_security_events_event_check`). */
export const OAUTH_SECURITY_EVENTS = [
    "assertion_rejected",
    "introspection_rejected",
    "code_reuse",
    "refresh_reuse",
    "refresh_grace_reuse",
    "consent_denied",
    "client_fetch_failed",
    "client_blocked",
    "dcr_registered",
    "personal_token_created",
    "grant_revoked",
] as const;
export type OauthSecurityEventName = (typeof OAUTH_SECURITY_EVENTS)[number];
