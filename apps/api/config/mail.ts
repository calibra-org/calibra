import app from "@adonisjs/core/services/app";
import { defineConfig, transports } from "@adonisjs/mail";
import type { SMTPConfig } from "@adonisjs/mail/types";

import env from "#start/env";

export interface SmtpSecurityInput {
    secure?: boolean;
    requireTls?: boolean;
    ignoreTls?: boolean;
    rejectUnauthorized?: boolean;
}

export interface SmtpSecurity {
    secure: boolean;
    requireTLS: boolean;
    ignoreTLS: boolean;
    tls: { rejectUnauthorized: boolean };
}

/**
 * Resolve SMTP transport security from env with safe defaults per environment:
 *
 * - **Production**: STARTTLS is *required* unless implicit TLS (`SMTP_SECURE=true`) is on, the
 *   relay certificate is verified, and `SMTP_IGNORE_TLS=true` is refused outright — credentials
 *   and password-reset links must never cross the wire in plaintext.
 * - **Development / test**: TLS is skipped by default so Mailpit (plain SMTP on the spin port)
 *   works out of the box; every knob can still be flipped to rehearse a production relay.
 */
export function resolveSmtpSecurity(input: SmtpSecurityInput, inProduction: boolean): SmtpSecurity {
    const secure = input.secure ?? false;
    if (inProduction && input.ignoreTls === true) {
        throw new Error("SMTP_IGNORE_TLS=true is not allowed in production — configure STARTTLS or SMTP_SECURE=true.");
    }
    const ignoreTLS = !secure && (input.ignoreTls ?? !inProduction);
    const requireTLS = !secure && !ignoreTLS && (input.requireTls ?? inProduction);
    return { secure, requireTLS, ignoreTLS, tls: { rejectUnauthorized: input.rejectUnauthorized ?? true } };
}

const security = resolveSmtpSecurity(
    {
        secure: env.get("SMTP_SECURE"),
        requireTls: env.get("SMTP_REQUIRE_TLS"),
        ignoreTls: env.get("SMTP_IGNORE_TLS"),
        rejectUnauthorized: env.get("SMTP_TLS_REJECT_UNAUTHORIZED"),
    },
    app.inProduction,
);

/**
 * nodemailer honours `authMethod` (the preferred SASL mechanism). Adonis' `SMTPConfig` type omits it,
 * but the SMTP transport hands this object straight to `nodemailer.createTransport`, so it applies.
 */
const smtpConfig: SMTPConfig & { authMethod: "PLAIN" | "LOGIN" } = {
    host: env.get("SMTP_HOST"),
    port: env.get("SMTP_PORT"),
    ...security,
    authMethod: env.get("SMTP_AUTH_METHOD") === "plain" ? "PLAIN" : "LOGIN",
    auth:
        env.get("SMTP_USERNAME") !== undefined
            ? {
                  type: "login",
                  user: env.get("SMTP_USERNAME") as string,
                  pass: env.get("SMTP_PASSWORD") ?? "",
              }
            : undefined,
};

/**
 * SMTP mail config. Dev/CI target is Mailpit (the spin writes `SMTP_HOST`/`SMTP_PORT`); production
 * points `SMTP_*` at the real relay and inherits the TLS-required defaults from
 * {@link resolveSmtpSecurity}.
 *
 * `MAIL_NOTIFICATIONS_ENABLED` gates outbound mail: when false (CI with no catcher), runners skip
 * `mail.sendLater(...)` and the messaging engine marks email deliveries `suppressed`.
 */
export default defineConfig({
    default: "smtp",
    from: {
        address: env.get("MAIL_FROM_ADDRESS"),
        name: env.get("MAIL_FROM_NAME"),
    },
    mailers: {
        smtp: transports.smtp(smtpConfig),
    },
});
