import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import mail from "@adonisjs/mail/services/main";

import { AiNoticeMail, type AiNoticePayload } from "#mails/ai_mails";
import type { GrantAccess } from "#services/ai/grant_types";
import { ShopMembers } from "#services/members/shop_members";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { adminShopUrl } from "#services/platform/admin_url";
import { currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";
import env from "#start/env";

/**
 * The bells and mails of the authorization server (`docs/mcp.md` §7.8): a new connection (bell to
 * owners and admins, mail to owners), a new personal token (bell and mail to owners), and a
 * connection used from a new place inside the refresh grace window (bell and mail to the member).
 * Revocation bells belong to the grant-revocation listener. A notice never fails its request.
 */

const ACCESS_LABEL: Record<GrantAccess, { fa: string; en: string }> = {
    read: { fa: "فقط خواندن", en: "read-only" },
    read_write: { fa: "خواندن و نوشتن", en: "read and write" },
};

function mailEnabled(): boolean {
    return env.get("MAIL_NOTIFICATIONS_ENABLED") === true;
}

async function send(payload: AiNoticePayload): Promise<void> {
    try {
        await mail.sendLater(new AiNoticeMail(payload));
    } catch (error) {
        logger.warn({ err: error }, "ai_notice_mail_failed");
    }
}

function locale(value: string | null | undefined): "fa" | "en" {
    return value === "en" ? "en" : "fa";
}

interface ShopRef {
    tenantId: number;
    slug: string;
    name: string;
}

/** Mails every owner of the current shop (request transaction; `accounts.email` is readable there). */
async function mailOwners(shop: ShopRef, build: (to: string, loc: "fa" | "en") => AiNoticePayload): Promise<void> {
    if (!mailEnabled()) return;
    const owners = await ShopMembers.owners(shop.tenantId, currentTrx());
    for (const owner of owners) {
        if (owner.email) await send(build(owner.email, locale(owner.locale)));
    }
}

/** A member connected an app (§4.2 approve). Runs on the request transaction. */
export async function notifyConnected(input: {
    shop: ShopRef;
    grantId: number;
    memberName: string;
    clientName: string;
    access: GrantAccess;
}): Promise<void> {
    const access = ACCESS_LABEL[input.access];
    await notifyAdmins({
        type: "ai.connected",
        titleKey: "notifications.ai_connected.title",
        bodyKey: "notifications.ai_connected.body",
        params: { member: input.memberName, client: input.clientName, access: access.fa },
        entityKind: "ai_grant",
        entityId: input.grantId,
        minRole: "admin",
    });
    const url = adminShopUrl(input.shop.slug, "/ai");
    await mailOwners(input.shop, (to, loc) => ({
        to,
        locale: loc,
        shop: input.shop.name,
        subject: { fa: "اپ هوش مصنوعی تازه‌ای وصل شد", en: "A new AI app was connected" },
        paragraphs: {
            fa: [`${input.memberName} اپ «${input.clientName}» را با دسترسی ${access.fa} به فروشگاه ${input.shop.name} وصل کرد.`],
            en: [`${input.memberName} connected “${input.clientName}” to ${input.shop.name} with ${access.en} access.`],
        },
        link: { url, fa: "دیدن اتصال‌ها", en: "See connections" },
    }));
}

/** A member created a personal access token (§4.3). Runs on the request transaction. */
export async function notifyPersonalToken(input: {
    shop: ShopRef;
    grantId: number;
    memberName: string;
    name: string;
}): Promise<void> {
    await notifyAdmins({
        type: "ai.personal_token_created",
        titleKey: "notifications.ai_personal_token_created.title",
        bodyKey: "notifications.ai_personal_token_created.body",
        params: { member: input.memberName, name: input.name },
        entityKind: "ai_grant",
        entityId: input.grantId,
        minRole: "owner",
    });
    const url = adminShopUrl(input.shop.slug, "/ai?tab=tokens");
    await mailOwners(input.shop, (to, loc) => ({
        to,
        locale: loc,
        shop: input.shop.name,
        subject: { fa: "توکن شخصی تازه‌ای ساخته شد", en: "A new personal token was created" },
        paragraphs: {
            fa: [`${input.memberName} توکن شخصی «${input.name}» را برای فروشگاه ${input.shop.name} ساخت.`],
            en: [`${input.memberName} created the personal token “${input.name}” for ${input.shop.name}.`],
        },
        link: { url, fa: "دیدن توکن‌ها", en: "See tokens" },
    }));
}

/**
 * A rotated refresh token came back inside the grace window from another network or device
 * (§4.1.3): bell and mail the member, with a link to disconnect. Tenant-less caller: the bell runs
 * inside the shop's own tenant transaction (§3.4 "Notification types").
 */
export async function notifyGraceReuse(grant: {
    id: number | string;
    tenant_id: number | string;
    user_id: number | string;
    account_id: number | string;
    name: string;
}): Promise<void> {
    try {
        const tenantId = Number(grant.tenant_id);
        await forEachTenant(async () => {
            await notifyAdmins({
                type: "ai.connected",
                titleKey: "notifications.ai_connection_new_place.title",
                bodyKey: "notifications.ai_connection_new_place.body",
                params: { client: grant.name },
                entityKind: "ai_grant",
                entityId: Number(grant.id),
                userIds: [Number(grant.user_id)],
            });
        }, tenantId);
        if (!mailEnabled()) return;
        const admin = db.connection("postgres_admin");
        const account = (await admin
            .from("accounts")
            .where("id", String(grant.account_id))
            .select("email", "locale")
            .first()) as {
            email: string | null;
            locale: string | null;
        } | null;
        const tenant = (await admin.from("tenants").where("id", tenantId).select("slug", "name").first()) as {
            slug: string;
            name: string;
        } | null;
        if (!account?.email || !tenant) return;
        await send({
            to: account.email,
            locale: locale(account.locale),
            shop: tenant.name,
            subject: { fa: "اتصال هوش مصنوعی از جای تازه‌ای استفاده شد", en: "An AI connection was used from a new place" },
            paragraphs: {
                fa: [
                    `اتصال «${grant.name}» به فروشگاه ${tenant.name} از شبکه یا دستگاه دیگری تمدید شد.`,
                    "اگر کار شما نبوده، همین حالا آن را قطع کنید.",
                ],
                en: [
                    `The connection “${grant.name}” to ${tenant.name} was refreshed from a different network or device.`,
                    "If this was not you, disconnect it now.",
                ],
            },
            link: { url: adminShopUrl(tenant.slug, `/ai?connection=${grant.id}`), fa: "قطع اتصال", en: "Disconnect" },
        });
    } catch (error) {
        logger.warn({ err: error }, "ai_grace_reuse_notice_failed");
    }
}
