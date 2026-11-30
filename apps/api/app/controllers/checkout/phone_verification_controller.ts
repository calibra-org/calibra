import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { canonicalIdentifier, invalidOtpResponse, otpThrottledResponse } from "#controllers/auth/otp_controller";
import { OrderStatus } from "#enums/order_status";
import { AccountRuleException } from "#exceptions/domain_exceptions";
import Order from "#models/order";
import User from "#models/user";
import { emailVerificationService } from "#services/account/email_verification_service";
import { phoneAccountService } from "#services/account/phone_account_service";
import { readCheckoutSettings } from "#services/checkout_settings";
import { normalizeIranianMobile } from "#services/messaging/phone";
import { recordAuthEvent } from "#services/metrics/domain_metrics";
import { OtpThrottledError, otpService } from "#services/otp_service";
import UserTransformer from "#transformers/user_transformer";

const verifyPhoneValidator = vine.compile(
    vine.object({
        phone: vine.string().trim().minLength(3).maxLength(32),
        code: vine.string().trim().fixedLength(6),
    }),
);

/**
 * `POST /api/v1/checkout/verify-phone` — the guest buyer's one verification step inside checkout,
 * just before the order is placed. The code (requested through `POST /auth/otp/request`, same
 * limits, same SMS) proves the buyer owns the mobile; only then does the number get an account:
 *
 * - **No account for the phone** → a shopper user + customer is created with the name from the
 *   draft's billing address, the typed address filed as the default address, and a welcome
 *   SMS / email queued. A typed email starts the usual email verification (the address becomes the
 *   account email only once its link is opened — an unverified email never becomes a sign-in
 *   handle).
 * - **An account owns the phone** → the code is proof of ownership: the buyer is signed in. Their
 *   name and addresses stay as they are (blank name fields are filled; the typed address is added
 *   only when it is not already in the book).
 *
 * Either way the guest cart (and its checkout draft) moves to the customer, earlier guest orders
 * placed with the same phone in this shop are linked to it, and a bearer token comes back so the
 * storefront sets the session before submitting — a payment-gateway return then lands signed in.
 * A signed-in request (409), a shop that switched the feature off (403), an invalid phone (422),
 * a wrong or expired code (422) and a throttled phone (429) change nothing.
 */
export default class CheckoutPhoneVerificationController {
    async verify(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(verifyPhoneValidator);
        if (ctx.auth.user) {
            throw new AccountRuleException("E_ALREADY_SIGNED_IN", "You are already signed in", 409);
        }
        const settings = await readCheckoutSettings();
        if (!settings.guestAutoAccount) {
            throw new AccountRuleException("E_GUEST_ACCOUNT_DISABLED", "This shop does not create accounts at checkout", 403);
        }
        const phone = normalizeIranianMobile(canonicalIdentifier(payload.phone));
        if (!phone) {
            throw new AccountRuleException("E_PHONE_INVALID", "Enter a valid mobile number", 422);
        }

        let ok: boolean;
        try {
            ok = await otpService.verify(phone, payload.code, "login");
        } catch (error) {
            if (error instanceof OtpThrottledError) {
                recordAuthEvent("login_locked");
                return otpThrottledResponse(ctx, error);
            }
            throw error;
        }
        if (!ok) {
            recordAuthEvent("login_fail");
            return invalidOtpResponse(ctx);
        }

        const locale = ctx.i18n.locale ?? "fa";
        const { user, created: userCreated } = await phoneAccountService.findOrCreateUser(phone, locale);
        if (user.deletedAt) {
            recordAuthEvent("login_locked");
            throw new AccountRuleException("E_ACCOUNT_LOCKED", "Account unavailable", 401);
        }
        /** Shop owners sign in through the admin; a shop session for them has no customer to check out as. */
        if (user.role !== "customer") {
            throw new AccountRuleException("E_STAFF_ACCOUNT", "This number belongs to a shop owner account", 409);
        }
        if (!userCreated) {
            user.lastLoginAt = DateTime.utc();
            await user.save();
        }

        const draft = await this.guestDraft(ctx);
        const billing = draft?.billingAddress ?? draft?.shippingAddress ?? null;
        const { customer } = await phoneAccountService.ensureCustomer(
            user,
            phone,
            { firstName: billing?.firstName ?? null, lastName: billing?.lastName ?? null },
            "checkout",
        );
        const filed = await phoneAccountService.fileAddress(customer, draft?.shippingAddress ?? billing);

        /** The guest cart joins the shopper's (merged when they already had one); its draft follows. */
        const cart = await ctx.cart.assignCustomer(Number(customer.id));
        ctx.cart = cart;
        if (draft) {
            draft.customerId = customer.id;
            draft.cartHash = String(cart.id);
            await draft.save();
        }

        const claimed = await phoneAccountService.claimGuestOrders(customer, phone, "checkout", user.id);

        const email = draft?.billingEmail ?? billing?.email ?? null;
        if (userCreated) {
            await phoneAccountService.sendWelcome(user, phone, email, customer.firstName);
            if (email) {
                try {
                    await emailVerificationService.request(user, email);
                } catch {
                    /** An email already used by another account (or throttled) just stays unverified. */
                }
            }
        }

        const token = await User.accessTokens.create(user);
        recordAuthEvent("login_success");
        ctx.response.clearCookie("cart_token");

        return {
            data: {
                user: new UserTransformer(user).toObject(),
                token: {
                    type: "bearer",
                    value: token.value!.release(),
                    expires_at: token.expiresAt?.toISOString() ?? null,
                },
                account: {
                    created: userCreated,
                    claimed_orders: claimed.length,
                    address_saved: filed !== null,
                },
            },
        };
    }

    /** This guest cart's open checkout draft (with its addresses), or `null` before checkout opened. */
    private async guestDraft(ctx: HttpContext): Promise<Order | null> {
        const draft = await Order.query()
            .where("cart_hash", String(ctx.cart.id))
            .where("status", OrderStatus.Draft)
            .whereNull("customer_id")
            .orderBy("id", "desc")
            .preload("billingAddress")
            .preload("shippingAddress")
            .first();
        return draft ?? null;
    }
}
