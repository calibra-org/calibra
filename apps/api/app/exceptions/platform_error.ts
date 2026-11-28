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

    async handle(error: this, ctx: HttpContext) {
        return ctx.response.status(error.status).json({ errors: [{ message: error.message, code: error.code, ...error.meta }] });
    }
}
