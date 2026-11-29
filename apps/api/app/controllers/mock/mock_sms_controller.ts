import type { HttpContext } from "@adonisjs/core/http";
import app from "@adonisjs/core/services/app";
import vine from "@vinejs/vine";

import { renderInboxPage } from "#services/mock_sms/inbox_page";
import { type MockGatewayResponse, type MockSmsMessage, mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";

const configValidator = vine.compile(
    vine.object({
        latency_ms: vine.number().min(0).max(60_000).optional(),
        dlr_delay_ms: vine.number().min(0).max(600_000).nullable().optional(),
        dlr_outcome: vine.enum(["delivered", "failed", "blacklisted"] as const).optional(),
        fail_next: vine
            .object({
                kind: vine.enum([
                    "unauthorized",
                    "invalid_key",
                    "out_of_credit",
                    "invalid_number",
                    "server_error",
                    "timeout",
                ] as const),
                remaining: vine.number().withoutDecimals().min(1).max(100),
            })
            .nullable()
            .optional(),
        callback_url: vine.string().url({ require_tld: false }).optional(),
        reset: vine.boolean().optional(),
    }),
);

function present(message: MockSmsMessage) {
    return {
        id: message.id,
        kind: message.kind,
        receptor: message.receptor,
        sender: message.sender,
        text: message.text,
        template: message.template,
        tokens: message.tokens,
        otp: message.otp,
        status: message.status,
        status_text: message.statusText,
        state: mockSmsGateway.stateOf(message),
        segments: message.segments,
        cost: message.cost,
        report_state: message.reportState,
        created_at: message.createdAt,
        reported_at: message.reportedAt,
    };
}

/**
 * Dev/test-only mock SMS gateway + inbox (`/__mock/sms/*`). The `v1/:key/...` routes speak the
 * Kavenegar wire format and are what the `mock` SMS driver calls over HTTP; `api/*` drives the
 * inbox UI and tests (list, flush delivery reports, inject failures). Registered only outside
 * production (`start/routes/mock_sms.ts`); every action re-checks as a second fence.
 */
export default class MockSmsController {
    private guard(ctx: HttpContext): boolean {
        if (app.inProduction) {
            ctx.response.status(404).send({ errors: [{ message: "Not found", code: "E_NOT_FOUND" }] });
            return false;
        }
        return true;
    }

    private reply(ctx: HttpContext, result: MockGatewayResponse) {
        return ctx.response.status(result.status).send(result.body);
    }

    private params(ctx: HttpContext): Record<string, unknown> {
        return { ...ctx.request.qs(), ...ctx.request.body() };
    }

    async send(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        return this.reply(ctx, await mockSmsGateway.send(String(ctx.params.key), this.params(ctx)));
    }

    async lookup(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        return this.reply(ctx, await mockSmsGateway.lookup(String(ctx.params.key), this.params(ctx)));
    }

    async status(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        return this.reply(ctx, await mockSmsGateway.status(String(ctx.params.key), this.params(ctx)));
    }

    async accountInfo(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        return this.reply(ctx, await mockSmsGateway.accountInfo(String(ctx.params.key)));
    }

    async inbox(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        ctx.response.header("Content-Type", "text/html; charset=utf-8");
        return renderInboxPage();
    }

    async messages(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        const qs = ctx.request.qs();
        const list = mockSmsGateway.list({
            phone: typeof qs.phone === "string" && qs.phone ? qs.phone : undefined,
            status: typeof qs.status === "string" && qs.status ? qs.status : undefined,
            q: typeof qs.q === "string" && qs.q ? qs.q : undefined,
            limit: qs.limit ? Number(qs.limit) : undefined,
        });
        return { data: list.map(present) };
    }

    /** Newest message for a phone — the one-liner e2e helpers want (`.data.otp`). */
    async latest(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        const phone = String(ctx.request.qs().phone ?? "");
        const message = mockSmsGateway.list({ phone, limit: 1 })[0];
        if (!message)
            return ctx.response.status(404).send({ errors: [{ message: "No message for that phone", code: "E_NOT_FOUND" }] });
        return { data: present(message) };
    }

    async clear(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        mockSmsGateway.clear();
        return ctx.response.noContent();
    }

    async showConfig(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        return { data: this.configView() };
    }

    async updateConfig(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        const payload = await configValidator.validate(ctx.request.body());
        if (payload.reset) mockSmsGateway.reset();
        mockSmsGateway.configure({
            ...(payload.latency_ms !== undefined ? { latencyMs: payload.latency_ms } : {}),
            ...(payload.dlr_delay_ms !== undefined ? { dlrDelayMs: payload.dlr_delay_ms } : {}),
            ...(payload.dlr_outcome !== undefined ? { dlrOutcome: payload.dlr_outcome } : {}),
            ...(payload.fail_next !== undefined ? { failNext: payload.fail_next } : {}),
            ...(payload.callback_url !== undefined ? { callbackUrl: payload.callback_url } : {}),
        });
        return { data: this.configView() };
    }

    async flushReports(ctx: HttpContext) {
        if (!this.guard(ctx)) return;
        return { data: { flushed: await mockSmsGateway.flushReports() } };
    }

    private configView() {
        const c = mockSmsGateway.config;
        return {
            latency_ms: c.latencyMs,
            dlr_delay_ms: c.dlrDelayMs,
            dlr_outcome: c.dlrOutcome,
            fail_next: c.failNext,
            callback_url: c.callbackUrl,
        };
    }
}
