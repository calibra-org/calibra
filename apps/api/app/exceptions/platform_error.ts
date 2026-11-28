import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

/**
 * Control-plane error with a caller-chosen status + machine code (`E_PLAN_IN_USE`,
 * `E_INVALID_TRANSITION`, …). Platform services throw it so controllers stay thin; it self-handles
 * to the shared `{ errors: [{ message, code, field?, ...meta }] }` envelope. The fixed-code domain
 * exceptions in `domain_exceptions.ts` can't carry the per-case codes the console branches on.
 */
export class PlatformError extends Exception {
    declare code: string;
    declare status: number;
    readonly meta?: Record<string, unknown>;

    constructor(status: number, code: string, message: string, meta?: Record<string, unknown>) {
        super(message, { status, code });
        this.meta = meta;
    }

    /**
     * The `message` is localized from `messages.errors.platform.<CODE>` (Accept-Language) when the
     * catalog has the code; otherwise the English message passed to the constructor is sent as is.
     */
    async handle(error: this, ctx: HttpContext) {
        const key = `messages.errors.platform.${error.code}`;
        const message = ctx.i18n?.hasMessage(key) ? ctx.i18n.t(key, error.meta ?? {}) : error.message;
        return ctx.response.status(error.status).json({ errors: [{ message, code: error.code, ...error.meta }] });
    }
}
