import { Logger } from "@adonisjs/core/logger";
import { test } from "@japa/runner";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { rootCertificates } from "node:tls";

import { REDACT_PATHS } from "#config/logger";
import { resolveSmtpSecurity, smtpTrustAnchors } from "#config/mail";
import { maskRecipient, normalizeIranianMobile, toE164, toLatinDigits } from "#services/messaging/phone";
import { KavenegarSmsProvider } from "#services/messaging/providers/kavenegar_provider";
import { TEMPLATES } from "#services/messaging/templates";

test.group("Messaging / Iranian phone normalisation", () => {
    for (const [input, expected] of [
        ["09121234567", "09121234567"],
        ["+989121234567", "09121234567"],
        ["00989121234567", "09121234567"],
        ["989121234567", "09121234567"],
        ["9121234567", "09121234567"],
        ["۰۹۱۲ ۱۲۳ ۴۵۶۷", "09121234567"],
        ["٠٩١٢-١٢٣-٤٥٦٧", "09121234567"],
        ["(0912) 123 4567", "09121234567"],
    ] as const) {
        test(`${input} → ${expected}`, ({ assert }) => {
            assert.equal(normalizeIranianMobile(input), expected);
        });
    }

    for (const input of ["02188776655", "+14155550100", "0912123456", "abc", "", null]) {
        test(`rejects ${JSON.stringify(input)}`, ({ assert }) => {
            assert.isNull(normalizeIranianMobile(input));
        });
    }

    test("helpers", ({ assert }) => {
        assert.equal(toLatinDigits("کد ۱۲۳"), "کد 123");
        assert.equal(toE164("09121234567"), "+989121234567");
        assert.equal(maskRecipient("09121234567"), "0912****567");
        assert.equal(maskRecipient("sara@example.com"), "sa**@example.com");
    });
});

test.group("Messaging / Kavenegar delivery-report parsing", () => {
    const provider = new KavenegarSmsProvider({ apiKey: "k", baseUrl: "https://example.invalid", timeoutMs: 100 });
    for (const [status, mapped, errorCode] of [
        ["10", "delivered", null],
        ["11", "failed", "undelivered"],
        ["14", "failed", "blacklisted"],
        ["4", "sent", null],
    ] as const) {
        test(`status ${status} → ${mapped}`, ({ assert }) => {
            const [report] = provider.parseDeliveryReport({ body: { messageid: "9", status }, query: {}, headers: {} });
            assert.equal(report.status, mapped);
            assert.equal(report.errorCode ?? null, errorCode);
        });
    }

    test("ignores malformed callbacks", ({ assert }) => {
        assert.lengthOf(provider.parseDeliveryReport({ body: {}, query: {}, headers: {} }), 0);
    });
});

test.group("Messaging / SMTP security defaults", () => {
    test("production requires STARTTLS and verifies certificates by default", ({ assert }) => {
        assert.deepEqual(resolveSmtpSecurity({}, true), {
            secure: false,
            requireTLS: true,
            ignoreTLS: false,
            tls: { rejectUnauthorized: true },
        });
    });

    test("production refuses SMTP_IGNORE_TLS", ({ assert }) => {
        assert.throws(() => resolveSmtpSecurity({ ignoreTls: true }, true), /not allowed in production/);
    });

    test("implicit TLS turns STARTTLS knobs off", ({ assert }) => {
        assert.deepEqual(resolveSmtpSecurity({ secure: true }, true), {
            secure: true,
            requireTLS: false,
            ignoreTLS: false,
            tls: { rejectUnauthorized: true },
        });
    });

    test("development defaults to plain SMTP for Mailpit but can rehearse TLS", ({ assert }) => {
        assert.isTrue(resolveSmtpSecurity({}, false).ignoreTLS);
        assert.isTrue(resolveSmtpSecurity({ ignoreTls: false, requireTls: true }, false).requireTLS);
    });
});

test.group("Messaging / SMTP certificate pin (on-box MTA)", () => {
    const PEM = "-----BEGIN CERTIFICATE-----\nMIIBpinned\n-----END CERTIFICATE-----\n";

    test("a CA file adds the pinned certificate on top of the public roots", ({ assert }) => {
        const dir = mkdtempSync(join(tmpdir(), "smtp-ca-"));
        try {
            const file = join(dir, "cert.pem");
            writeFileSync(file, PEM);
            const anchors = smtpTrustAnchors(file);
            assert.lengthOf(anchors ?? [], rootCertificates.length + 1);
            assert.equal(anchors?.at(-1), PEM);
            assert.includeMembers(anchors ?? [], [rootCertificates[0]], "a relay with a public certificate still verifies");
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test("no file configured, or not written yet, keeps Node's defaults instead of failing boot", ({ assert }) => {
        assert.isUndefined(smtpTrustAnchors(undefined));
        assert.isUndefined(smtpTrustAnchors(""));
        assert.isUndefined(smtpTrustAnchors(join(tmpdir(), "raayti-no-such-mail-cert.pem")));
    });
});

test.group("Messaging / log redaction", () => {
    test("secret-bearing keys never reach the log stream", ({ assert }) => {
        const lines: string[] = [];
        const sink = new Writable({
            write(chunk, _encoding, done) {
                lines.push(String(chunk));
                done();
            },
        });
        const logger = new Logger({
            enabled: true,
            name: "redaction-test",
            level: "info",
            redact: { paths: REDACT_PATHS, censor: "[redacted]" },
            destination: sink,
        });
        logger.info(
            { token: "abc123", code: "654321", payload: { reset_token: "t0k", password: "p@ss" }, err: { code: "ECONNREFUSED" } },
            "secret test",
        );
        const line = lines.join("");
        for (const secret of ["abc123", "654321", "t0k", "p@ss"]) assert.notInclude(line, secret);
        assert.include(line, "ECONNREFUSED", "error codes stay readable");
    });
});

test.group("Messaging / template catalog", () => {
    test("every SMS body names the shop and fits the OTP in fa and en", ({ assert }) => {
        for (const locale of ["fa", "en"] as const) {
            const text = TEMPLATES.otp.smsText!({ locale, shopName: "Aurora", params: {}, secret: { code: "123456" } });
            assert.include(text, "Aurora");
            assert.include(text, "123456");
        }
    });

    test("emails render RTL for fa and LTR for en", ({ assert }) => {
        const ctx = { shopName: "Aurora", params: { order_number: 1042, total: "1,000" }, secret: {} };
        assert.include(TEMPLATES.order_placed.email!({ ...ctx, locale: "fa" }).html, 'dir="rtl"');
        assert.include(TEMPLATES.order_placed.email!({ ...ctx, locale: "en" }).html, 'dir="ltr"');
    });
});
