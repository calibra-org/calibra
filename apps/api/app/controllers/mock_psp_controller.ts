import type { HttpContext } from "@adonisjs/core/http";
import i18nManager from "@adonisjs/i18n/services/main";

import {
    renderClosedPage,
    renderNotFoundPage,
    renderPaymentPage,
    renderReturnPage,
    renderTimeoutPage,
} from "#services/payments/mock_psp/mock_psp_pages";
import {
    applyOutcome,
    callbackUrlFor,
    createPayment,
    expire,
    findPayment,
    injectFailure,
    inquirePayment,
    listPayments,
    MOCK_OUTCOMES,
    type MockHttpResult,
    type MockOutcome,
    refundPayment,
    verifyPayment,
} from "#services/payments/mock_psp/mock_psp_service";

/**
 * HTTP face of the mock PSP (`/__mock/psp/*`) and the dev shopper return pages
 * (`/__mock/shop/checkout/*`). Dev/test only — the route group is not registered in production.
 * The JSON endpoints answer like ZarinPal v4; the HTML endpoints are what the shopper's browser
 * sees on the PSP's domain.
 */
export default class MockPspController {
    async request(ctx: HttpContext) {
        return this.json(ctx, (await injectFailure("request", ctx.request.qs())) ?? createPayment(ctx.request.body()));
    }

    async verify(ctx: HttpContext) {
        return this.json(ctx, (await injectFailure("verify", ctx.request.qs())) ?? verifyPayment(ctx.request.body()));
    }

    async inquiry(ctx: HttpContext) {
        return this.json(ctx, (await injectFailure("inquiry", ctx.request.qs())) ?? inquirePayment(ctx.request.body()));
    }

    async refund(ctx: HttpContext) {
        return this.json(ctx, (await injectFailure("refund", ctx.request.qs())) ?? refundPayment(ctx.request.body()));
    }

    /** `GET /pg/StartPay/:authority` — the hosted payment page. */
    async startPay(ctx: HttpContext) {
        const payment = findPayment(String(ctx.params.authority));
        if (!payment) return this.html(ctx, renderNotFoundPage(), 404);
        if (payment.state === "created" && Date.now() > payment.expiresAt) {
            return this.html(ctx, renderClosedPage(payment, expire(payment), true));
        }
        if (payment.state !== "created") {
            if (payment.outcome === "bank_timeout") return this.html(ctx, renderTimeoutPage(payment));
            return this.html(ctx, renderClosedPage(payment, callbackUrlFor(payment), false));
        }
        return this.html(ctx, renderPaymentPage(payment, ctx.request.url()));
    }

    /** `POST /pg/StartPay/:authority` — the shopper picked an outcome. */
    async submit(ctx: HttpContext) {
        const payment = findPayment(String(ctx.params.authority));
        if (!payment) return this.html(ctx, renderNotFoundPage(), 404);
        const outcome = String(ctx.request.input("outcome", ""));
        if (!(MOCK_OUTCOMES as readonly string[]).includes(outcome)) {
            return this.html(ctx, renderPaymentPage(payment, ctx.request.url()), 422);
        }
        if (payment.state === "created" && Date.now() > payment.expiresAt) {
            return ctx.response.redirect(expire(payment));
        }
        const result = await applyOutcome(payment, outcome as MockOutcome, Number(ctx.request.input("delay_seconds", 30)));
        if (!result.redirect) return this.html(ctx, renderTimeoutPage(payment));
        return ctx.response.redirect(result.redirect);
    }

    /** `GET /_debug/payments[/:authority]` — inspect mock state (tests, the simulate command, curious humans). */
    async debug(ctx: HttpContext) {
        if (ctx.params.authority) {
            const payment = findPayment(String(ctx.params.authority));
            if (!payment) return ctx.response.status(404).json({ errors: [{ message: "unknown authority" }] });
            return { data: payment };
        }
        return { data: listPayments() };
    }

    /** `GET /__mock/shop/checkout/:kind` — dev shopper return page. */
    async shopReturn(ctx: HttpContext) {
        const reason = (ctx.request.input("reason") as string | null) ?? null;
        const kind = ctx.params.kind === "success" ? "success" : reason === "verify_pending" ? "pending" : "failed";
        const i18n = i18nManager.locale("fa");
        const reasonText = reason
            ? i18n.t(`payments.reasons.${reason}`, {}, i18n.t("payments.reasons.gateway_error", {}, reason))
            : null;
        return this.html(
            ctx,
            renderReturnPage({
                kind,
                orderNumber: (ctx.request.input("order_number") as string | null) ?? null,
                orderKey: (ctx.request.input("order_key") as string | null) ?? null,
                reason,
                reasonText,
            }),
        );
    }

    private json(ctx: HttpContext, result: MockHttpResult) {
        return ctx.response.status(result.status).json(result.body);
    }

    private html(ctx: HttpContext, html: string, status = 200) {
        ctx.response.header("Content-Type", "text/html; charset=utf-8");
        ctx.response.header("Cache-Control", "no-store");
        return ctx.response.status(status).send(html);
    }
}
