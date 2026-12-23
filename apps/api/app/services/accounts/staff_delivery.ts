import logger from "@adonisjs/core/services/logger";
import mail from "@adonisjs/mail/services/main";

import { ShopCreatedMail, StaffCodeMail, StaffContactNoticeMail, StaffInvitationMail, StaffResetMail } from "#mails/staff_mails";
import { type SupportMailPayload, SupportTicketMail } from "#mails/support_mails";
import type { SmsProvider } from "#services/messaging/contracts";
import { maskRecipient } from "#services/messaging/phone";
import { smsProvider } from "#services/messaging/sms_registry";
import { adminOrigin } from "#services/platform/admin_url";
import { staffTestCode } from "#services/platform/signup_config";
import env from "#start/env";

/**
 * One message to a staff account's own address. Staff messages are platform messages: they have no
 * tenant, so they never go through the tenant-scoped messaging outbox (`message_deliveries` is FORCE
 * RLS). SMS goes synchronously through the platform SMS account, mail through the queued mailer.
 * Team invitations and the shop-created notice are mail only. Raayti Support notices to a member
 * (`docs/support.md` §5 "Notifications") ride the same two transports.
 */
export type StaffMessage =
    | { kind: "code"; channel: "sms" | "email"; to: string; code: string; ttlMinutes: number; locale: string }
    | { kind: "reset"; to: string; token: string; url: string; ttlMinutes: number; locale: string }
    | { kind: "contact_notice"; channel: "sms" | "email"; to: string; field: "email" | "phone"; masked: string; locale: string }
    | {
          kind: "invitation";
          to: string;
          token: string;
          url: string;
          shopName: string;
          inviterName: string | null;
          role: "owner" | "admin" | "staff";
          expiresAt: Date;
          locale: string;
      }
    | {
          kind: "shop_created";
          to: string;
          shopName: string;
          shopUrl: string;
          adminUrl: string;
          trialDays: number;
          pendingReview: boolean;
          locale: string;
      }
    /** A Raayti Support text to a member's verified phone (`#services/support/ticket_notifier`). */
    | { kind: "support_sms"; to: string; text: string }
    /** A Raayti Support mail to a member (`SupportTicketMail`). */
    | { kind: "support_mail"; to: string; mail: SupportMailPayload };

type Sink = (message: StaffMessage) => void | Promise<void>;

let sink: Sink | null = null;
let providerOverride: SmsProvider | null = null;

/**
 * Test seam: capture every staff message instead of sending it (codes, reset links, notices).
 * Returns a restore function.
 */
export function setStaffMessageSink(next: Sink | null): () => void {
    const previous = sink;
    sink = next;
    return () => {
        sink = previous;
    };
}

/** Test seam: the SMS transport staff codes go out on (the platform account by default). */
export function setStaffSmsProvider(next: SmsProvider | null): () => void {
    const previous = providerOverride;
    providerOverride = next;
    return () => {
        providerOverride = previous;
    };
}

function locale(value: string): "fa" | "en" {
    return value === "en" ? "en" : "fa";
}

/** The admin host, for the WebOTP binding line (`@<host> #<code>`). */
function adminHost(): string {
    try {
        return new URL(adminOrigin()).host;
    } catch {
        return "dashboard.raayti.com";
    }
}

/** The SMS text of a staff code: the code, a do-not-share line, and the WebOTP binding last. */
export function staffCodeSmsText(code: string): string {
    return [`کد ورود رایتی: ${code}`, "این کد را به کسی ندهید.", "", `@${adminHost()} #${code}`].join("\n");
}

/**
 * Whether a text to `phone` can arrive at all: `false` when the platform's SMS driver is `log` (it sends
 * nothing) or cannot be built. Ask before issuing a code, and before looking up any account, so the
 * honest 503 says nothing about who has one. A staging test phone needs no text.
 */
export function canTextStaff(phone: string): boolean {
    if (sink || staffTestCode(phone) !== null) return true;
    try {
        return (providerOverride ?? smsProvider()).metadata.id !== "log";
    } catch (error) {
        logger.error({ err: String(error) }, "staff sms provider could not be built");
        return false;
    }
}

async function sendSms(to: string, text: string, code?: string): Promise<void> {
    /** A test phone is somebody's real number on a real network: it is never texted. */
    if (staffTestCode(to) !== null) {
        logger.info({ phone: maskRecipient(to) }, "staff text for a staging test phone (no SMS sent)");
        return;
    }
    const provider = providerOverride ?? smsProvider();
    const template = env.get("SMS_TEMPLATE_OTP")?.trim();
    if (code && template && provider.sendTemplate) {
        await provider.sendTemplate({ to, template, tokens: [code], text });
        return;
    }
    await provider.sendText({ to, from: env.get("SMS_FROM") ?? null, text });
}

async function sendMail(message: StaffMessage): Promise<void> {
    if (!env.get("MAIL_NOTIFICATIONS_ENABLED")) {
        logger.warn({ kind: message.kind }, "staff mail skipped: MAIL_NOTIFICATIONS_ENABLED is false");
        return;
    }
    if (message.kind === "support_sms") return;
    if (message.kind === "support_mail") {
        await mail.sendLater(new SupportTicketMail(message.mail));
        return;
    }
    if (message.kind === "reset") {
        await mail.sendLater(
            new StaffResetMail({
                to: message.to,
                resetUrl: message.url,
                ttlMinutes: message.ttlMinutes,
                locale: locale(message.locale),
            }),
        );
    } else if (message.kind === "invitation") {
        await mail.sendLater(
            new StaffInvitationMail({
                to: message.to,
                inviteUrl: message.url,
                shopName: message.shopName,
                inviterName: message.inviterName,
                role: message.role,
                expiresAt: message.expiresAt,
                locale: locale(message.locale),
            }),
        );
    } else if (message.kind === "shop_created") {
        await mail.sendLater(
            new ShopCreatedMail({
                to: message.to,
                shopName: message.shopName,
                shopUrl: message.shopUrl,
                adminUrl: message.adminUrl,
                trialDays: message.trialDays,
                pendingReview: message.pendingReview,
                locale: locale(message.locale),
            }),
        );
    } else if (message.kind === "code") {
        await mail.sendLater(
            new StaffCodeMail({
                to: message.to,
                code: message.code,
                ttlMinutes: message.ttlMinutes,
                locale: locale(message.locale),
            }),
        );
    } else {
        await mail.sendLater(
            new StaffContactNoticeMail({
                to: message.to,
                field: message.field,
                masked: message.masked,
                locale: locale(message.locale),
            }),
        );
    }
}

/**
 * Sends one staff message. Never logs the code, token or link. Throws on a provider failure, so the
 * caller decides whether the failure may show (a contact-change code) or must not (a login code or a
 * reset mail, whose answer has to look the same whether or not an account exists).
 */
export async function deliverStaffMessage(message: StaffMessage): Promise<void> {
    if (sink) {
        await sink(message);
        return;
    }
    if (message.kind === "code" && message.channel === "sms") {
        await sendSms(message.to, staffCodeSmsText(message.code), message.code);
        return;
    }
    if (message.kind === "contact_notice" && message.channel === "sms") {
        const text =
            message.field === "phone"
                ? `شمارهٔ موبایل حساب رایتی شما به ${message.masked} تغییر کرد. اگر کار شما نبوده، با پشتیبانی تماس بگیرید.`
                : `ایمیل حساب رایتی شما به ${message.masked} تغییر کرد. اگر کار شما نبوده، با پشتیبانی تماس بگیرید.`;
        await sendSms(message.to, text);
        return;
    }
    if (message.kind === "support_sms") {
        await sendSms(message.to, message.text);
        return;
    }
    await sendMail(message);
}
