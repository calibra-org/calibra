import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { AddressRuleException } from "#exceptions/domain_exceptions";
import { GatewayNotImplementedException } from "#exceptions/payment_exceptions";
import type Cart from "#models/cart";
import Customer from "#models/customer";
import CustomerAddress from "#models/customer_address";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import OrderAddressIranExtension from "#models/order_address_iran_extension";
import PaymentGateway from "#models/payment_gateway";
import User from "#models/user";
import { throwIfErrors, validateAddressForCountry } from "#services/address_country_validator";
import { orderFactory } from "#services/order_factory";
import { fillProfileName, resolveSelfRecipient, type SelfRecipient } from "#services/self_recipient";
import { withTenantTransaction } from "#services/tenant_context";
import OrderTransformer from "#transformers/order_transformer";
import { readImplementationStatus } from "#transformers/payment_gateway_transformer";
import { type CheckoutDraftPayload, checkoutDraftValidator } from "#validators/checkout/draft_validator";

/** An address as the checkout persists it onto the order (typed in the form, or copied from the book). */
interface CheckoutAddressPayload {
    first_name: string;
    last_name: string;
    company?: string | null;
    address_line_1: string;
    address_line_2?: string | null;
    city: string;
    region_id?: number | null;
    region_text?: string | null;
    postcode?: string | null;
    plaque?: string | null;
    unit?: string | null;
    country: string;
    phone?: string | null;
    email?: string | null;
}

/** Copy a saved address-book entry into the checkout address shape. */
function addressPayloadOf(address: CustomerAddress): CheckoutAddressPayload {
    return {
        first_name: address.firstName,
        last_name: address.lastName,
        company: address.company,
        address_line_1: address.addressLine1,
        address_line_2: address.addressLine2,
        city: address.city,
        region_id: address.regionId === null ? null : Number(address.regionId),
        region_text: address.regionText,
        postcode: address.postcode,
        plaque: address.plaque,
        unit: address.unit,
        country: address.country,
        phone: address.phone,
    };
}

/**
 * Storefront checkout controller for `GET /api/v1/checkout` and `PUT /api/v1/checkout`. The
 * `cart_middleware` already resolves `ctx.cart`. The draft order is materialized lazily — first
 * GET creates one, second GET returns the same row, PUT patches addresses + payment + note onto
 * it.
 */
export default class CheckoutDraftController {
    async show(ctx: HttpContext) {
        const cart = ctx.cart;
        const order = await this.materializeDraft(cart, ctx.i18n.locale);
        await this.loadForResponse(order);
        return { data: new OrderTransformer(order).forDetail() };
    }

    async update(ctx: HttpContext) {
        const cart = ctx.cart;
        const order = await this.materializeDraft(cart, ctx.i18n.locale);
        const payload = await ctx.request.validateUsing(checkoutDraftValidator);

        const saved = payload.shipping_address_id ? await this.findSavedAddress(ctx, cart, payload.shipping_address_id) : null;
        const shipping = await this.resolveRecipient(ctx, cart, "shipping", payload.shipping_address);
        const billing = await this.resolveRecipient(ctx, cart, "billing", payload.billing_address);

        await withTenantTransaction(async (trx) => {
            order.useTransaction(trx);
            for (const typed of [shipping, billing]) {
                if (typed?.customer) await fillProfileName(typed.customer, typed.profileFill, trx);
            }
            if (saved) {
                const fromBook = { ...addressPayloadOf(saved), email: payload.billing_email ?? null };
                await this.persistAddress(ctx, order, "shipping", fromBook, payload.shipping_iran_extension ?? null);
                if (!payload.billing_address) {
                    await this.persistAddress(ctx, order, "billing", fromBook, payload.billing_iran_extension ?? null);
                }
                /** Remembered so the next checkout preselects the address this one shipped to. */
                saved.useTransaction(trx);
                saved.lastUsedAt = DateTime.utc();
                await saved.save();
            } else if (payload.billing_email !== undefined) {
                order.billingEmail = payload.billing_email ?? null;
            }
            if (billing) {
                await this.persistAddress(ctx, order, "billing", billing.address, payload.billing_iran_extension ?? null);
            }
            if (shipping && !saved) {
                await this.persistAddress(ctx, order, "shipping", shipping.address, payload.shipping_iran_extension ?? null);
            }
            if (payload.payment_gateway_id !== undefined) {
                const gateway = await PaymentGateway.find(payload.payment_gateway_id, { client: trx });
                if (!gateway) {
                    throw new Exception("Payment method is unavailable", {
                        status: 422,
                        code: "E_PAYMENT_GATEWAY_INVALID",
                    });
                }
                if (readImplementationStatus(gateway) === "stub") {
                    throw new GatewayNotImplementedException(gateway.code, "init");
                }
                if (!gateway.enabled) {
                    throw new Exception("Payment method is unavailable", {
                        status: 422,
                        code: "E_PAYMENT_GATEWAY_INVALID",
                    });
                }
                order.paymentGatewayIdSnapshot = gateway.id;
                order.paymentMethodCodeSnapshot = gateway.code;
                order.paymentMethodTitleSnapshot = gateway.code;
            }
            if (payload.customer_note !== undefined) {
                order.customerNote = payload.customer_note ?? null;
            }
            await order.save();
        });

        await this.loadForResponse(order);
        return { data: new OrderTransformer(order).forDetail() };
    }

    /**
     * Either return an existing draft attached to this customer (or cart), or build one from the
     * current cart via {@link OrderFactory}. The draft is keyed on the cart's `customer_id` when
     * the user is authenticated; otherwise on `cart_hash = cart.id`. An existing draft is re-synced
     * from the cart every time, so cart edits made after checkout first opened (quantity, coupon,
     * shipping rate) are what `submit` charges.
     */
    private async materializeDraft(cart: Cart, locale: string): Promise<Order> {
        const existing = await this.findExistingDraft(cart);
        if (existing) return orderFactory.resyncDraft(existing, cart, { locale });
        return orderFactory.fromCart(cart, { locale });
    }

    private async findExistingDraft(cart: Cart): Promise<Order | null> {
        if (cart.customerId !== null) {
            // oxlint-disable-next-line raayti/orders-listed-scope -- checkout drafts only; a document order leaves draft in the transaction that makes it
            const own = await Order.query()
                .where("customer_id", Number(cart.customerId))
                .where("status", OrderStatus.Draft)
                .orderBy("id", "desc")
                .first();
            if (own) return own;
        }
        // oxlint-disable-next-line raayti/orders-listed-scope -- checkout drafts only; a document order leaves draft in the transaction that makes it
        return Order.query().where("cart_hash", String(cart.id)).where("status", OrderStatus.Draft).orderBy("id", "desc").first();
    }

    /**
     * A typed checkout address with its recipient settled. "I'm the recipient"
     * (`recipient_is_self: true`, or a signed-in shopper's address with no recipient at all) takes
     * the name + phone from the shopper's profile — a nameless profile takes the supplied name, which
     * the caller then stores on the customer (`profileFill`). A guest can't be "self": the flag is
     * refused on `first_name`, and an omitted recipient fails the country rules as usual.
     */
    private async resolveRecipient(
        ctx: HttpContext,
        cart: Cart,
        kind: "billing" | "shipping",
        input: CheckoutDraftPayload["shipping_address"],
    ): Promise<{
        address: CheckoutAddressPayload;
        customer: Customer | null;
        profileFill: SelfRecipient["profileFill"];
    } | null> {
        if (!input) return null;
        const { recipient_is_self: recipientIsSelf, ...fields } = input;
        const typed: CheckoutAddressPayload = {
            ...fields,
            first_name: fields.first_name ?? "",
            last_name: fields.last_name ?? "",
        };
        const omitted = !typed.first_name.trim() && !typed.last_name.trim() && !typed.phone?.trim();
        const wantsSelf = recipientIsSelf === true || (recipientIsSelf === undefined && omitted);
        if (!wantsSelf) return { address: typed, customer: null, profileFill: {} };

        const customer = cart.customerId === null ? null : await Customer.find(Number(cart.customerId));
        if (!customer) {
            if (recipientIsSelf !== true) return { address: typed, customer: null, profileFill: {} };
            throwIfErrors(
                [{ field: "first_name", rule: "self_guest", message: "Sign in to use your account as the recipient" }],
                ctx.i18n,
                `${kind}_address.`,
            );
        }
        const user = await User.find(Number(customer!.userId));
        const self = resolveSelfRecipient(customer!, user, {
            firstName: fields.first_name,
            lastName: fields.last_name,
            phone: fields.phone,
        });
        throwIfErrors(self.errors, ctx.i18n, `${kind}_address.`);
        return {
            address: { ...typed, first_name: self.firstName as string, last_name: self.lastName as string, phone: self.phone },
            customer: customer!,
            profileFill: self.profileFill,
        };
    }

    /**
     * A saved address of the cart's (signed-in) shopper. Someone else's address id — or any id from
     * a guest cart — answers 404, exactly like the address book does.
     */
    private async findSavedAddress(ctx: HttpContext, cart: Cart, id: number): Promise<CustomerAddress> {
        const address =
            cart.customerId === null
                ? null
                : await CustomerAddress.query().where("id", id).where("customer_id", Number(cart.customerId)).first();
        if (!address) {
            throw new AddressRuleException(
                "E_ADDRESS_NOT_FOUND",
                ctx.i18n.t("messages.errors.addresses.not_found", {}, "Address not found"),
                404,
            );
        }
        return address;
    }

    private async persistAddress(
        ctx: HttpContext,
        order: Order,
        kind: "billing" | "shipping",
        payload: CheckoutAddressPayload,
        iranExt: {
            national_id?: string | null;
            corporate_national_id?: string | null;
            economic_code?: string | null;
            legal_company_name_fa?: string | null;
        } | null,
    ): Promise<void> {
        const country = payload.country.toUpperCase();
        const errors = await validateAddressForCountry({
            first_name: payload.first_name,
            last_name: payload.last_name,
            address_line_1: payload.address_line_1,
            city: payload.city,
            region_id: payload.region_id ?? null,
            region_text: payload.region_text ?? null,
            postcode: payload.postcode ?? null,
            country,
            phone: payload.phone ?? null,
            iran_extension: iranExt ?? null,
        });
        throwIfErrors(errors, ctx.i18n, `${kind}_address.`);

        const existing = await OrderAddress.query().where("order_id", Number(order.id)).where("kind", kind).first();
        const row = existing ?? new OrderAddress();
        row.orderId = order.id;
        row.kind = kind;
        row.firstName = payload.first_name;
        row.lastName = payload.last_name;
        row.company = payload.company ?? null;
        row.addressLine1 = payload.address_line_1;
        row.addressLine2 = payload.address_line_2 ?? null;
        row.city = payload.city;
        row.regionId = payload.region_id ?? null;
        row.regionText = payload.region_text ?? null;
        row.postcode = payload.postcode ?? null;
        row.plaque = payload.plaque ?? null;
        row.unit = payload.unit ?? null;
        row.country = country;
        row.phone = payload.phone ?? null;
        row.email = payload.email ?? null;
        row.attributes = row.attributes ?? {};
        await row.save();

        if (country === "IR" && iranExt && Object.values(iranExt).some((v) => v)) {
            await OrderAddressIranExtension.updateOrCreate(
                { orderAddressId: row.id },
                {
                    orderAddressId: row.id,
                    nationalId: iranExt.national_id ?? null,
                    corporateNationalId: iranExt.corporate_national_id ?? null,
                    economicCode: iranExt.economic_code ?? null,
                    legalCompanyNameFa: iranExt.legal_company_name_fa ?? null,
                },
            );
        } else if (country !== "IR") {
            await OrderAddressIranExtension.query().where("order_address_id", Number(row.id)).delete();
        }

        if (kind === "billing" && payload.email) {
            order.billingEmail = payload.email;
        }
    }

    private async loadForResponse(order: Order): Promise<void> {
        await order.load("lineItems");
        await order.load("billingAddress");
        await order.load("shippingAddress");
        await order.load("shippingLines");
        await order.load("taxLines");
        await order.load("statusHistory");
    }
}
