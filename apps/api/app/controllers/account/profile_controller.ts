import type { HttpContext } from "@adonisjs/core/http";
import app from "@adonisjs/core/services/app";
import { DateTime } from "luxon";

import type Customer from "#models/customer";
import CustomerIranProfile from "#models/customer_iran_profile";
import CustomerMarketingConsentHistory from "#models/customer_marketing_consent_history";
import CustomerMarketingPref from "#models/customer_marketing_pref";
import type User from "#models/user";
import { emailVerificationService } from "#services/account/email_verification_service";
import { requireShopper } from "#services/account/shopper";
import { withTenantTransaction } from "#services/tenant_context";
import ShopperProfileTransformer from "#transformers/shopper_profile_transformer";
import { emailChangeValidator, emailVerifyValidator, profileUpdateValidator } from "#validators/account/profile_validator";

/** Validation messages for the account area live under `messages.account_validator` (fa + en). */
const MESSAGES_PREFIX = "messages.account_validator";

/**
 * `/api/v1/account/profile` — the shopper's personal info, edited one field at a time like the
 * Digikala profile page: name, national ID (checksum-validated), birth date, gender, newsletter
 * opt-in (the email channel of the existing marketing prefs) and a verified email.
 */
export default class ProfileController {
    async show(ctx: HttpContext) {
        const { user, customer } = await requireShopper(ctx);
        return { data: await this.serialize(user, customer) };
    }

    async update(ctx: HttpContext) {
        const { user, customer } = await requireShopper(ctx);
        const payload = await ctx.request.validateUsing(profileUpdateValidator, {
            messagesProvider: ctx.i18n.createMessagesProvider(MESSAGES_PREFIX),
        });

        await withTenantTransaction(async (trx) => {
            customer.useTransaction(trx);
            if (payload.first_name !== undefined) customer.firstName = payload.first_name;
            if (payload.last_name !== undefined) customer.lastName = payload.last_name;
            if (payload.gender !== undefined) customer.gender = payload.gender;
            if (payload.birth_date !== undefined) {
                customer.birthDate = payload.birth_date === null ? null : DateTime.fromISO(payload.birth_date, { zone: "utc" });
            }
            if (customer.$isDirty) await customer.save();

            if (payload.national_id !== undefined) {
                /** Only the national ID column — the fiscal fields of the same row stay untouched. */
                const existing = await CustomerIranProfile.query({ client: trx })
                    .where("customer_id", Number(customer.id))
                    .first();
                if (existing) {
                    existing.useTransaction(trx);
                    existing.nationalId = payload.national_id;
                    await existing.save();
                } else if (payload.national_id !== null) {
                    await CustomerIranProfile.create(
                        { customerId: Number(customer.id), nationalId: payload.national_id },
                        { client: trx },
                    );
                }
            }

            if (payload.newsletter !== undefined) {
                await this.setNewsletter(customer, user, payload.newsletter, trx);
            }
        });

        return { data: await this.serialize(user, customer) };
    }

    /** `POST /api/v1/account/profile/email` — mail a one-time verification link to a new address. */
    async requestEmail(ctx: HttpContext) {
        const { user, customer } = await requireShopper(ctx);
        const payload = await ctx.request.validateUsing(emailChangeValidator, {
            messagesProvider: ctx.i18n.createMessagesProvider(MESSAGES_PREFIX),
        });
        const result = await emailVerificationService.request(user, payload.email);
        ctx.response.status(202);
        return {
            data: await this.serialize(user, customer),
            /** Echoed outside production only, so e2e runs can open the link without a mailbox. */
            dev_token: app.inProduction ? null : result.token,
        };
    }

    /**
     * `POST /api/v1/account/email/verify` — consume the emailed token. Unauthenticated on purpose:
     * the link may be opened on another device; the token alone proves mailbox ownership.
     */
    async verifyEmail(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(emailVerifyValidator, {
            messagesProvider: ctx.i18n.createMessagesProvider(MESSAGES_PREFIX),
        });
        const user = await emailVerificationService.verify(payload.token);
        return { data: { email: String(user.email), email_verified_at: user.emailVerifiedAt?.toISO() ?? null } };
    }

    /** Same-value writes are no-ops (no history row), so a flip-back never pollutes the timeline. */
    private async setNewsletter(
        customer: Customer,
        user: User,
        optIn: boolean,
        trx: Parameters<Parameters<typeof withTenantTransaction>[0]>[0],
    ): Promise<void> {
        const now = DateTime.utc();
        let prefs = await CustomerMarketingPref.query({ client: trx }).where("customer_id", Number(customer.id)).first();
        if (prefs && prefs.emailOptIn === optIn) return;
        if (!prefs && !optIn) return;
        if (!prefs) {
            prefs = await CustomerMarketingPref.create(
                { customerId: Number(customer.id), emailOptIn: false, smsOptIn: false, phoneCallOptIn: false },
                { client: trx },
            );
        }
        prefs.useTransaction(trx);
        prefs.emailOptIn = optIn;
        prefs.emailOptInAt = now;
        prefs.emailOptInSource = "account";
        await prefs.save();
        await CustomerMarketingConsentHistory.create(
            {
                customerId: Number(customer.id),
                channel: "email",
                optedIn: optIn,
                source: "account",
                occurredAt: now,
                actorUserId: Number(user.id),
            },
            { client: trx },
        );
    }

    private async serialize(user: User, customer: Customer) {
        const [iran, prefs, pendingEmail] = await Promise.all([
            CustomerIranProfile.query().where("customer_id", Number(customer.id)).first(),
            CustomerMarketingPref.query().where("customer_id", Number(customer.id)).first(),
            emailVerificationService.pending(user),
        ]);
        return new ShopperProfileTransformer({
            user,
            customer,
            nationalId: iran?.nationalId ?? null,
            newsletter: prefs?.emailOptIn ?? false,
            pendingEmail,
        }).toObject();
    }
}
