import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

/**
 * Every refusal of the self-serve signup endpoints (`/api/v1/signup*`), with the stable `E_*` code
 * the marketing page maps to its own Persian copy. Self-handles to the shared
 * `{ errors: [{ message, code, ...meta }] }` envelope; the message is read from
 * `messages.errors.signup.<CODE>` in the request locale (Persian by default) and falls back to the
 * English text given here. `retryAfter` (seconds) becomes the `Retry-After` header and stays in the
 * body as `retry_after`, so a server action can render «۱۵ دقیقهٔ دیگر» without parsing headers.
 */
export class SignupError extends Exception {
    declare code: string;
    declare status: number;
    readonly meta: Record<string, unknown>;
    readonly retryAfter: number | null;

    constructor(
        status: number,
        code: string,
        message: string,
        meta: Record<string, unknown> = {},
        retryAfter: number | null = null,
    ) {
        super(message, { status, code });
        this.meta = meta;
        this.retryAfter = retryAfter === null ? null : Math.max(1, Math.ceil(retryAfter));
    }

    async handle(error: this, ctx: HttpContext) {
        const key = `messages.errors.signup.${error.code}`;
        const message = ctx.i18n?.hasMessage(key) ? ctx.i18n.t(key, error.meta) : error.message;
        const body: Record<string, unknown> = { message, code: error.code, ...error.meta };
        if (error.retryAfter !== null) {
            ctx.response.header("Retry-After", String(error.retryAfter));
            body.retry_after = error.retryAfter;
        }
        return ctx.response.status(error.status).json({ errors: [body] });
    }

    /**
     * Every signup refusal is an expected answer, 503s included (closed mode, the breaker, a provider
     * outage): the services log the cause once with the phone masked, so no stack trace is reported here.
     */
    report() {}
}

/** 503 `E_SIGNUP_PAUSED`: `SIGNUP_MODE=closed` (the default), or the platform SMS breaker is open. */
export function signupPaused(retryAfter: number | null = null): SignupError {
    return new SignupError(503, "E_SIGNUP_PAUSED", "Signup is paused right now.", {}, retryAfter);
}
