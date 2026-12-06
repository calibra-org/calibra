import type { HttpContext } from "@adonisjs/core/http";

/**
 * Typed failures of `TenantProvisioningService`. Each caller maps them to its own wire contract:
 * the console keeps its 422 `E_PROVISION_FAILED` + `field: "slug"` answer, self-serve signup answers
 * 409 `E_SLUG_TAKEN` / 422 `E_SLUG_RESERVED` and friends. They are plain errors on purpose (no
 * self-handling), so an unmapped one surfaces as a 500 instead of leaking a half-decided status.
 *
 * The English messages are for logs only: anything shown to a person goes through
 * `localizedProvisioningMessage`, which reads `messages.errors.platform.<code>` in the request locale.
 */
export abstract class ProvisioningError extends Error {
    /** Stable machine code (`E_SLUG_TAKEN`, …). */
    abstract readonly code: string;
    /** The input field the failure belongs to, for inline form errors. */
    abstract readonly field: "slug" | "plan_key" | "owner_email";
}

/** Another tenant (any status, archived and deleted included) already holds the slug or its subdomain. */
export class SlugTaken extends ProvisioningError {
    readonly code = "E_SLUG_TAKEN";
    readonly field = "slug";
    constructor(readonly slug: string) {
        super(`Tenant slug "${slug}" is already taken.`);
        this.name = "SlugTaken";
    }
}

/** The slug is a platform label (`#services/platform/reserved_slugs`). */
export class SlugReserved extends ProvisioningError {
    readonly code = "E_SLUG_RESERVED";
    readonly field = "slug";
    constructor(readonly slug: string) {
        super(`Tenant slug "${slug}" is reserved.`);
        this.name = "SlugReserved";
    }
}

/** The slug is not lowercase alphanumerics joined by single dashes. */
export class SlugInvalid extends ProvisioningError {
    readonly code = "E_SLUG_INVALID";
    readonly field = "slug";
    constructor(readonly slug: string) {
        super(`Tenant slug "${slug}" is invalid (lowercase alphanumerics + single dashes only).`);
        this.name = "SlugInvalid";
    }
}

/** The plan is archived: no new shop may start on it. */
export class PlanArchived extends ProvisioningError {
    readonly code = "E_PLAN_ARCHIVED";
    readonly field = "plan_key";
    constructor(readonly planKey: string) {
        super(`Plan "${planKey}" is archived.`);
        this.name = "PlanArchived";
    }
}

/** The plan key matches no plan (plans are seeded by the system seeder). */
export class PlanNotFound extends ProvisioningError {
    readonly code = "E_PLAN_NOT_FOUND";
    readonly field = "plan_key";
    constructor(readonly planKey: string) {
        super(`Plan "${planKey}" not found — seed plans first.`);
        this.name = "PlanNotFound";
    }
}

/** Neither an owner email nor an owner phone was given: the owner could never sign in. */
export class OwnerContactMissing extends ProvisioningError {
    readonly code = "E_OWNER_REQUIRED";
    readonly field = "owner_email";
    constructor() {
        super("Tenant owner needs an email or a phone.");
        this.name = "OwnerContactMissing";
    }
}

/**
 * An account already holds the owner's email or phone, but has not verified it. Provisioning never
 * attaches a shop by an unverified contact (`docs/multi-workspace.md` §3.1): the console answers 409
 * and offers an invitation instead.
 */
export class AccountUnverified extends ProvisioningError {
    readonly code = "E_ACCOUNT_UNVERIFIED";
    readonly field = "owner_email";
    constructor(readonly contact: "email" | "phone") {
        super(`An account holds the owner's ${contact} without verifying it.`);
        this.name = "AccountUnverified";
    }
}

/**
 * The person-facing text of a provisioning failure in the request's locale
 * (`messages.errors.platform.<code>`), falling back to the English log message when the catalog has
 * no entry for the code or the request carries no i18n.
 */
export function localizedProvisioningMessage(ctx: HttpContext, err: ProvisioningError): string {
    const key = `messages.errors.platform.${err.code}`;
    return ctx.i18n?.hasMessage(key) ? ctx.i18n.t(key) : err.message;
}
