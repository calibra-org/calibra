import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

/**
 * Family of domain exceptions that controllers can throw instead of hand-building
 * `response.status(...).json({ errors: [...] })` envelopes. Each one self-handles to
 * keep the response shape consistent: `{ errors: [{ message, code, ...meta }] }`.
 *
 * Throw one of these instead of doing the envelope inline; the global exception
 * handler picks them up via the framework's `handle()` mechanism.
 */
abstract class DomainException extends Exception {
    declare code: string;
    declare status: number;

    async handle(error: this, ctx: HttpContext) {
        return ctx.response.status(error.status).json({ errors: [{ message: error.message, code: error.code, ...error.meta }] });
    }

    /** Additional fields merged into the error envelope (`{ rule: "...", field: "...", ... }`). */
    meta?: Record<string, unknown>;
}

/** 404 — entity not found. Prefer Lucid's `findOrFail` which throws this automatically. */
export class ResourceNotFoundException extends DomainException {
    static status = 404;
    static code = "E_NOT_FOUND";
    constructor(message = "resource not found", meta?: Record<string, unknown>) {
        super(message, { status: 404, code: "E_NOT_FOUND" });
        this.meta = meta;
    }
}

/** 409 — request conflicts with current state (e.g. already-rolled-back import). */
export class ResourceConflictException extends DomainException {
    static status = 409;
    static code = "E_CONFLICT";
    constructor(message = "conflict", meta?: Record<string, unknown>) {
        super(message, { status: 409, code: "E_CONFLICT" });
        this.meta = meta;
    }
}

/** 410 — resource existed but is no longer available (expired download window, deleted asset). */
export class ResourceGoneException extends DomainException {
    static status = 410;
    static code = "E_GONE";
    constructor(message = "no longer available", meta?: Record<string, unknown>) {
        super(message, { status: 410, code: "E_GONE" });
        this.meta = meta;
    }
}

/**
 * A cart mutation the shop's live state refuses (product unpublished, out of stock, more units than
 * are left, …). Keeps the throw site's stable `E_*` code on the wire in every environment, so the
 * storefront can explain the exact problem in the shopper's language; `meta` carries the numbers it
 * needs (e.g. `available` for `E_INSUFFICIENT_STOCK`).
 */
export class CartRuleException extends DomainException {
    constructor(code: string, message: string, status = 422, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}

/**
 * A shopper-account rule the request runs into (email taken, return window over, review already
 * moderated, …). Same wire shape as {@link CartRuleException}: the stable `E_*` code plus a message
 * the global handler localizes from `messages.errors.*`.
 */
export class AccountRuleException extends DomainException {
    constructor(code: string, message: string, status = 422, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}

/**
 * A marketing-lead rule the public lead form runs into (`E_LEAD_PHONE_INVALID`). Same wire shape as
 * {@link CartRuleException}; the global handler localizes the message from `messages.errors.lead.*`.
 */
export class LeadRuleException extends DomainException {
    constructor(code: string, message: string, status = 422, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}

/**
 * An address-book rule the request breaks (`E_ADDRESS_LIMIT_REACHED`, `E_ADDRESS_NOT_FOUND`). Same
 * envelope as {@link CartRuleException}: a stable `E_*` code the storefront maps to its own copy,
 * plus the already-localized message.
 */
export class AddressRuleException extends DomainException {
    constructor(code: string, message: string, status = 422, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}

/**
 * A shopper-feature rule (lists, recently viewed, product alerts) refused with a stable,
 * feature-specific `E_*` code the storefront translates — same envelope as {@link CartRuleException}.
 */
export class ShopperRuleException extends CartRuleException {}

/** An order action the state machine allows but the admin must take another way (`E_ORDER_USE_MARK_PAID`, …). */
export class OrderRuleException extends DomainException {
    constructor(code: string, message: string, status = 422, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}

/** 422 — request was well-formed but violates a business rule (state machine, totals, …). */
export class BusinessRuleException extends DomainException {
    static status = 422;
    static code = "E_BUSINESS_RULE";
    constructor(message: string, rule: string, meta?: Record<string, unknown>) {
        super(message, { status: 422, code: "E_BUSINESS_RULE" });
        this.meta = { rule, ...meta };
    }
}

/**
 * A storefront Composer refusal (`E_COMPOSER_*`: session gone, lock held or lost, stale revision,
 * invalid design, …). Same envelope as {@link CartRuleException}; `meta` carries what the editor
 * needs (`holder`, `revision`, `issues`). Editor responses are `no-store` (the session middleware).
 */
export class ComposerRuleException extends DomainException {
    constructor(code: string, message: string, status: number, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}

/**
 * A Pages rule refused the request (`E_PAGE_*`, `E_PAGES_LIMIT`): page not found (404), never
 * published / trashed / still referenced (409), not publishable (422 + `issues`). Same envelope as
 * {@link ComposerRuleException}; `meta` carries what the admin and the editor show (`references`,
 * `issues`).
 */
export class PageRuleException extends DomainException {
    constructor(code: string, message: string, status: number, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}

/**
 * A page field was refused (`E_PAGE_SLUG_INVALID`, `E_PAGE_SLUG_TAKEN`, `E_PAGE_MEDIA_NOT_FOUND`),
 * answered in the VineJS 422 shape so forms put the message on the field: `{ errors: [{ message,
 * rule: <code>, field }] }`.
 */
export class PageFieldException extends Exception {
    static status = 422;

    constructor(
        readonly rule: string,
        readonly field: string,
        message: string,
        readonly meta?: Record<string, unknown>,
    ) {
        super(message, { status: 422, code: rule });
    }

    async handle(error: this, ctx: HttpContext) {
        const item: Record<string, unknown> = { message: error.message, rule: error.rule, field: error.field };
        if (error.meta) item.meta = error.meta;
        return ctx.response.status(422).json({ errors: [item] });
    }
}

/**
 * A staff account or team rule (`docs/multi-workspace.md`): a role below a route's minimum
 * (`E_ROLE_REQUIRED` + `required`), an impersonation token on a route it may not use
 * (`E_IMPERSONATION_SCOPE`), a wrong code or password on a contact change, a taken email or phone.
 * Same wire shape as {@link AccountRuleException}: the stable `E_*` code plus a localized message.
 */
export class StaffRuleException extends DomainException {
    constructor(code: string, message: string, status = 422, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}

/**
 * A Raayti Support refusal (`E_TICKET_*`, `E_SUPPORT_*`: ticket closed, stale reply, version
 * mismatch, attachment type or size, daily ticket limit, …). Same envelope as
 * {@link CartRuleException}; the factories in `#services/support/ticket_rules` localize the message
 * from `messages.support.errors.*` and put what the UI needs (`limit`, `latest_message_id`, …) in
 * `meta`.
 */
export class SupportRuleException extends DomainException {
    constructor(code: string, message: string, status = 422, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }
}
