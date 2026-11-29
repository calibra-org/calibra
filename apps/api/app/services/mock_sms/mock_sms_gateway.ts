import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { normalizeIranianMobile, toLatinDigits } from "#services/messaging/phone";
import { MOCK_DEFAULT_API_KEY } from "#services/messaging/sms_registry";
import env from "#start/env";

/**
 * In-process fake of an Iranian SMS gateway, wire-compatible with Kavenegar's REST API
 * (`{base}/{API-KEY}/sms/send.json`, `verify/lookup.json`, `sms/status.json`; responses
 * `{ return: { status, message }, entries }`; HTTP status mirrors `return.status`). The `mock`
 * SMS driver is the production Kavenegar adapter pointed here, so dev traffic exercises the real
 * adapter → HTTP → delivery-report path.
 *
 * Behaviour knobs (all switchable at runtime through `POST /__mock/sms/api/config`):
 * - `latencyMs` — added to every gateway response.
 * - `dlrDelayMs` — delay before the delivery report is POSTed back (`null` = only on
 *   `POST /__mock/sms/api/reports/flush`; the test default).
 * - `dlrOutcome` — default report: `delivered` | `failed` | `blacklisted`.
 * - `failNext` — inject the next N gateway failures: `unauthorized` (401), `invalid_key` (403),
 *   `out_of_credit` (418), `invalid_number` (411), `server_error` (500), `timeout` (no answer
 *   until the adapter gives up).
 *
 * Magic receptors (by last 4 digits) for deterministic scenarios without touching config:
 * `…0000` invalid number (411) · `…0001` undelivered report · `…0002` blacklisted report ·
 * `…0003` out of credit (418).
 *
 * Messages live in memory (newest first, capped) and are snapshotted to `tmp/mock-sms-inbox.json`
 * outside tests so the dev inbox survives an HMR restart. Never registered in production.
 */

export type MockFailure = "unauthorized" | "invalid_key" | "out_of_credit" | "invalid_number" | "server_error" | "timeout";
export type MockDlrOutcome = "delivered" | "failed" | "blacklisted";

export interface MockSmsMessage {
    id: number;
    kind: "text" | "template";
    receptor: string;
    sender: string | null;
    text: string;
    template: string | null;
    tokens: string[];
    /** The OTP-looking code in the body (highlighted by the inbox). */
    otp: string | null;
    /** Kavenegar status code (1 queued, 5 sent to operator, 10 delivered, 11 undelivered, 14 blacklisted). */
    status: number;
    statusText: string;
    cost: number;
    segments: number;
    localId: string | null;
    plannedOutcome: MockDlrOutcome;
    reportState: "pending" | "sent" | "callback_failed";
    createdAt: string;
    reportedAt: string | null;
}

export interface MockGatewayConfig {
    latencyMs: number;
    dlrDelayMs: number | null;
    dlrOutcome: MockDlrOutcome;
    failNext: { kind: MockFailure; remaining: number } | null;
    callbackUrl: string;
}

export interface MockGatewayResponse {
    status: number;
    body: { return: { status: number; message: string }; entries: unknown };
}

const MAX_MESSAGES = 500;

const STATUS_TEXT: Record<number, string> = {
    1: "در صف ارسال",
    5: "ارسال شده به مخابرات",
    10: "رسیده به گیرنده",
    11: "نرسیده به گیرنده",
    14: "بلاک شده توسط گیرنده",
};

const FAILURES: Record<Exclude<MockFailure, "timeout">, { status: number; message: string }> = {
    unauthorized: { status: 401, message: "حساب کاربری غیرفعال شده است" },
    invalid_key: { status: 403, message: "کد شناسائی API-Key معتبر نمی‌باشد" },
    out_of_credit: { status: 418, message: "اعتبار حساب شما کافی نیست" },
    invalid_number: { status: 411, message: "دریافت کننده نامعتبر است" },
    server_error: { status: 500, message: "خطای داخلی سرور" },
};

function defaultConfig(): MockGatewayConfig {
    const base = env.get("API_PUBLIC_URL") ?? `http://127.0.0.1:${env.get("PORT")}`;
    const configuredDelay = env.get("SMS_MOCK_DLR_DELAY_MS");
    const token = env.get("SMS_WEBHOOK_TOKEN");
    return {
        latencyMs: 0,
        dlrDelayMs: configuredDelay ?? (app.inTest ? null : 1500),
        dlrOutcome: "delivered",
        failNext: null,
        callbackUrl: `${base.replace(/\/+$/, "")}/api/v1/webhooks/sms/mock${token ? `?token=${encodeURIComponent(token)}` : ""}`,
    };
}

/** Any non-ASCII character forces UCS-2 encoding (Persian always does). */
function isUnicode(text: string): boolean {
    for (const char of text) if (char.charCodeAt(0) > 0x7f) return true;
    return false;
}

/** Persian SMS segments: 70 UCS-2 chars (67 when concatenated); Latin-only bodies get 160/153. */
function segmentsOf(text: string): number {
    const unicode = isUnicode(text);
    const single = unicode ? 70 : 160;
    const multi = unicode ? 67 : 153;
    return text.length <= single ? 1 : Math.ceil(text.length / multi);
}

/** Only codes introduced by a login/verify phrase count — order numbers must not light up. */
function extractOtp(text: string): string | null {
    const match = toLatinDigits(text).match(/(?:کد (?:ورود|تأیید|تایید)|code)[^\d\n]{0,12}(\d{4,8})(?!\d)/i);
    return match ? match[1] : null;
}

/** How a template renders in the mock (real gateways render the panel-approved body). */
function renderTemplate(template: string, tokens: string[]): string {
    if (/otp|verify|code|login/i.test(template)) {
        return `کد تأیید شما: ${tokens[0] ?? ""}\nاین کد را در اختیار دیگران قرار ندهید.`;
    }
    return `[${template}] ${tokens.join(" ")}`;
}

function envelope(status: number, message: string, entries: unknown = null): MockGatewayResponse {
    return { status, body: { return: { status, message }, entries } };
}

export class MockSmsGateway {
    private messages: MockSmsMessage[] = [];
    private nextId = 870_000_001;
    private loaded = false;
    private persistTimer: NodeJS.Timeout | null = null;
    /** Messages awaiting a delivery report; `null` = manual (flush-only). */
    private readonly pendingReports = new Map<number, NodeJS.Timeout | null>();
    config: MockGatewayConfig = defaultConfig();

    /** The API key this gateway accepts. */
    apiKey(): string {
        return env.get("SMS_API_KEY") ?? MOCK_DEFAULT_API_KEY;
    }

    list(filter: { phone?: string; status?: string; q?: string; limit?: number } = {}): MockSmsMessage[] {
        this.load();
        const phone = filter.phone ? (normalizeIranianMobile(filter.phone) ?? toLatinDigits(filter.phone)) : null;
        const q = filter.q?.trim().toLowerCase();
        return this.messages
            .filter((m) => !phone || m.receptor.includes(phone))
            .filter((m) => !filter.status || this.stateOf(m) === filter.status)
            .filter((m) => !q || m.text.toLowerCase().includes(q) || (m.template ?? "").toLowerCase().includes(q))
            .slice(0, filter.limit ?? MAX_MESSAGES);
    }

    /** Coarse state for UI filters: `queued` | `sent` | `delivered` | `failed`. */
    stateOf(message: MockSmsMessage): "queued" | "sent" | "delivered" | "failed" {
        if (message.status === 10) return "delivered";
        if (message.status === 11 || message.status === 14 || message.status === 6) return "failed";
        if (message.status === 5) return "sent";
        return "queued";
    }

    find(id: number): MockSmsMessage | undefined {
        this.load();
        return this.messages.find((m) => m.id === id);
    }

    clear(): void {
        for (const timer of this.pendingReports.values()) if (timer) clearTimeout(timer);
        this.pendingReports.clear();
        this.messages = [];
        this.schedulePersist();
    }

    configure(patch: Partial<MockGatewayConfig>): MockGatewayConfig {
        this.config = { ...this.config, ...patch };
        return this.config;
    }

    reset(): void {
        this.clear();
        this.config = defaultConfig();
    }

    /** `sms/send.json`. */
    async send(apiKey: string, params: Record<string, unknown>): Promise<MockGatewayResponse> {
        const receptor = String(params.receptor ?? "");
        const text = String(params.message ?? "");
        if (!text.trim()) return envelope(413, "متن پیام خالی است");
        return this.accept(apiKey, receptor, () => ({
            kind: "text",
            text,
            template: null,
            tokens: [],
            sender: params.sender ? String(params.sender) : "10008663",
            localId: params.localid ? String(params.localid) : null,
        }));
    }

    /** `verify/lookup.json`. */
    async lookup(apiKey: string, params: Record<string, unknown>): Promise<MockGatewayResponse> {
        const template = String(params.template ?? "");
        const tokens = [params.token, params.token2, params.token3].filter((t) => t !== undefined && t !== "").map(String);
        if (!template) return envelope(424, "الگوی مورد نظر یافت نشد");
        if (tokens.length === 0) return envelope(431, "ساختار کد صحیح نمی‌باشد");
        if (tokens.some((token) => /\s/.test(token)))
            return envelope(422, "داده‌ها به دلیل وجود کاراکتر نامناسب قابل پردازش نیستند");
        return this.accept(apiKey, String(params.receptor ?? ""), () => ({
            kind: "template",
            text: renderTemplate(template, tokens),
            template,
            tokens,
            sender: "10008663",
            localId: null,
        }));
    }

    /** `sms/status.json`. */
    async status(apiKey: string, params: Record<string, unknown>): Promise<MockGatewayResponse> {
        const failure = await this.gate(apiKey, null);
        if (failure) return failure;
        const ids = String(params.messageid ?? "")
            .split(",")
            .map((v) => Number(v.trim()))
            .filter(Number.isFinite);
        const entries = ids.map((id) => {
            const message = this.find(id);
            return message
                ? { messageid: id, status: message.status, statustext: message.statusText }
                : { messageid: id, status: 100, statustext: "شناسه پیامک نامعتبر است" };
        });
        return envelope(200, "تایید شد", entries);
    }

    /** `account/info.json` — a fixed, generous balance (Kavenegar shape, Rial). */
    async accountInfo(apiKey: string): Promise<MockGatewayResponse> {
        const failure = await this.gate(apiKey, null);
        if (failure) return failure;
        return envelope(200, "تایید شد", { remaincredit: 1_000_000_000, expiredate: 0, type: "master" });
    }

    /** POST every pending delivery report now and wait for the callbacks to land. */
    async flushReports(): Promise<number> {
        const ids = [...this.pendingReports.keys()];
        for (const id of ids) {
            const timer = this.pendingReports.get(id);
            if (timer) clearTimeout(timer);
            this.pendingReports.delete(id);
            await this.deliverReport(id);
        }
        return ids.length;
    }

    private async accept(
        apiKey: string,
        rawReceptor: string,
        build: () => Pick<MockSmsMessage, "kind" | "text" | "template" | "tokens" | "sender" | "localId">,
    ): Promise<MockGatewayResponse> {
        const receptor = normalizeIranianMobile(rawReceptor);
        const failure = await this.gate(apiKey, receptor);
        if (failure) return failure;
        if (!receptor) return envelope(411, FAILURES.invalid_number.message);

        this.load();
        const fields = build();
        const segments = segmentsOf(fields.text);
        const message: MockSmsMessage = {
            id: this.nextId++,
            ...fields,
            receptor,
            otp: fields.kind === "template" ? (fields.tokens[0] ?? null) : extractOtp(fields.text),
            status: 5,
            statusText: STATUS_TEXT[5],
            segments,
            cost: segments * (isUnicode(fields.text) ? 1150 : 650),
            plannedOutcome: this.outcomeFor(receptor),
            reportState: "pending",
            createdAt: new Date().toISOString(),
            reportedAt: null,
        };
        this.messages.unshift(message);
        if (this.messages.length > MAX_MESSAGES) this.messages.length = MAX_MESSAGES;
        this.scheduleReport(message.id);
        this.schedulePersist();
        return envelope(200, "تایید شد", [
            {
                messageid: message.id,
                message: message.text,
                status: message.status,
                statustext: message.statusText,
                sender: message.sender,
                receptor: message.receptor,
                date: Math.floor(Date.now() / 1000),
                cost: message.cost,
            },
        ]);
    }

    /** Latency, key check, injected failures and magic receptors. Returns an error envelope or null. */
    private async gate(apiKey: string, receptor: string | null): Promise<MockGatewayResponse | null> {
        if (this.config.latencyMs > 0) await sleep(this.config.latencyMs);
        const injected = this.config.failNext;
        if (injected && injected.remaining > 0) {
            injected.remaining -= 1;
            if (injected.remaining === 0) this.config.failNext = null;
            if (injected.kind === "timeout") {
                await sleep((env.get("SMS_TIMEOUT_MS") ?? 8000) + 500);
                return envelope(504, "پاسخی دریافت نشد");
            }
            const failure = FAILURES[injected.kind];
            return envelope(failure.status, failure.message);
        }
        if (apiKey !== this.apiKey()) return envelope(403, FAILURES.invalid_key.message);
        if (receptor?.endsWith("0000")) return envelope(411, FAILURES.invalid_number.message);
        if (receptor?.endsWith("0003")) return envelope(418, FAILURES.out_of_credit.message);
        return null;
    }

    private outcomeFor(receptor: string): MockDlrOutcome {
        if (receptor.endsWith("0001")) return "failed";
        if (receptor.endsWith("0002")) return "blacklisted";
        return this.config.dlrOutcome;
    }

    private scheduleReport(id: number): void {
        const delay = this.config.dlrDelayMs;
        if (delay === null) {
            this.pendingReports.set(id, null);
            return;
        }
        const timer = setTimeout(() => {
            this.pendingReports.delete(id);
            void this.deliverReport(id);
        }, delay);
        timer.unref();
        this.pendingReports.set(id, timer);
    }

    private async deliverReport(id: number): Promise<void> {
        const message = this.find(id);
        if (!message) return;
        const status = message.plannedOutcome === "delivered" ? 10 : message.plannedOutcome === "blacklisted" ? 14 : 11;
        message.status = status;
        message.statusText = STATUS_TEXT[status];
        message.reportedAt = new Date().toISOString();
        try {
            const response = await fetch(this.config.callbackUrl, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({ messageid: String(id), status: String(status) }),
                signal: AbortSignal.timeout(5000),
            });
            message.reportState = response.ok ? "sent" : "callback_failed";
        } catch (error) {
            message.reportState = "callback_failed";
            logger.warn({ err: error, message_id: id }, "mock SMS gateway: delivery report callback failed");
        }
        this.schedulePersist();
    }

    private snapshotPath(): string {
        return app.tmpPath("mock-sms-inbox.json");
    }

    private load(): void {
        if (this.loaded) return;
        this.loaded = true;
        if (app.inTest) return;
        try {
            const raw = JSON.parse(readFileSync(this.snapshotPath(), "utf8")) as { nextId?: number; messages?: MockSmsMessage[] };
            this.messages = Array.isArray(raw.messages) ? raw.messages.slice(0, MAX_MESSAGES) : [];
            this.nextId = Math.max(this.nextId, Number(raw.nextId ?? 0));
        } catch {
            this.messages = [];
        }
    }

    private schedulePersist(): void {
        if (app.inTest || this.persistTimer) return;
        this.persistTimer = setTimeout(() => {
            this.persistTimer = null;
            try {
                mkdirSync(dirname(this.snapshotPath()), { recursive: true });
                writeFileSync(this.snapshotPath(), JSON.stringify({ nextId: this.nextId, messages: this.messages }));
            } catch (error) {
                logger.warn({ err: error }, "mock SMS gateway: snapshot write failed");
            }
        }, 250);
        this.persistTimer.unref();
    }
}

export const mockSmsGateway = new MockSmsGateway();

/** Mock routes exist only outside production — asserted by tests. */
export function shouldRegisterMockSmsRoutes(inProduction: boolean): boolean {
    return !inProduction;
}
