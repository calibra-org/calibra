import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { AddressRuleException } from "#exceptions/domain_exceptions";
import type Customer from "#models/customer";
import CustomerAddress from "#models/customer_address";
import CustomerIranProfile from "#models/customer_iran_profile";
import Region from "#models/region";
import { type CountryValidationError, throwIfErrors, validateAddressForCountry } from "#services/address_country_validator";
import { rulesFor } from "#services/country_address_rules/index";
import { toLatinDigits } from "#services/messaging/phone";
import phoneService, { PhoneNormalizationError } from "#services/phone_service";
import { fillProfileName, resolveSelfRecipient, withSelfErrors } from "#services/self_recipient";
import { withTenantTransaction } from "#services/tenant_context";
import { accountAddressesView } from "#table_views/account/addresses";
import CustomerAddressTransformer from "#transformers/customer_address_transformer";
import { addressCreateValidator, addressUpdateValidator } from "#validators/account/address_validator";

const accountAddressesListValidator = accountAddressesView.compileStrict({ defaultLimit: 100 });

/** How many addresses one shopper may keep. Generous for real use, a cap against scripted abuse. */
export const ADDRESS_BOOK_LIMIT = 20;

/** Persian / Arabic digits → ASCII, whitespace and dashes dropped (postcodes, plaques, units). */
function digitsOnly(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const cleaned = toLatinDigits(value).replace(/[\s-]/g, "");
    return cleaned === "" ? null : cleaned;
}

function blank(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const trimmed = toLatinDigits(value).trim();
    return trimmed === "" ? null : trimmed;
}

/**
 * The shopper's address book (`/api/v1/account/addresses`). Ownership is a security invariant:
 * every lookup is pre-scoped to the signed-in customer, so another shopper's address id answers
 * 404 (no existence leak). Field rules are country-aware (Iran: province + 10-digit postcode +
 * mobile) and their messages come back in the request's language.
 *
 * Address-book behaviour the storefront relies on: the first address becomes the default; setting
 * a default clears the previous one; deleting the default promotes the most recently used other
 * address; saving an exact duplicate returns the existing entry instead of a copy (so "save to my
 * addresses" at checkout never piles up duplicates); at most {@link ADDRESS_BOOK_LIMIT} entries.
 * The list comes default-first, then most recently used.
 */
export default class AddressesController {
    async index(ctx: HttpContext) {
        const customer = await this.requireCustomer(ctx);
        const parsed = await accountAddressesListValidator.validate(ctx.request.qs());
        /** Customer-scope pre-applied as a security invariant — a forged
         * `?filter[]=customer_id:eq:N` cannot read another customer's addresses. */
        const builder = CustomerAddress.query()
            .where("customer_id", Number(customer.id))
            .orderBy("is_default", "desc")
            .orderByRaw("last_used_at DESC NULLS LAST");
        const { data: rows, meta } = await accountAddressesView.run<CustomerAddress>(builder, parsed);
        return {
            data: rows.map((a) => new CustomerAddressTransformer(a).toObject()),
            meta,
            field_metadata: this.fieldMetadataFor(customer.countryDefault),
        };
    }

    async show(ctx: HttpContext) {
        const customer = await this.requireCustomer(ctx);
        const address = await this.findOwned(ctx, customer, ctx.params.id);
        return {
            data: new CustomerAddressTransformer(address).toObject(),
            meta: { field_metadata: this.fieldMetadataFor(address.country) },
        };
    }

    async store(ctx: HttpContext) {
        const customer = await this.requireCustomer(ctx);
        const payload = await ctx.request.validateUsing(addressCreateValidator);
        const country = payload.country.toUpperCase();
        const kind = payload.kind ?? "shipping";

        /**
         * "I'm the recipient" (or no recipient sent at all): name + phone come from the shopper's
         * profile. `recipient_is_self: false` means someone else receives it, so every recipient
         * field is required as sent; with the flag left out, each missing field defaults to the owner's.
         */
        const recipientOmitted = !blank(payload.first_name) && !blank(payload.last_name) && !blank(payload.phone);
        const self =
            payload.recipient_is_self === true || (payload.recipient_is_self === undefined && recipientOmitted)
                ? resolveSelfRecipient(customer, ctx.auth.getUserOrFail(), {
                      firstName: payload.first_name,
                      lastName: payload.last_name,
                      phone: payload.phone,
                  })
                : null;
        const owner =
            payload.recipient_is_self === false
                ? { firstName: null, lastName: null, phone: null }
                : await this.ownerContact(ctx, customer);
        const firstName = self ? self.firstName : (blank(payload.first_name) ?? owner.firstName);
        const lastName = self ? self.lastName : (blank(payload.last_name) ?? owner.lastName);
        const phone = this.normalizePhone(ctx, self ? self.phone : (payload.phone ?? owner.phone), country);
        const postcode = digitsOnly(payload.postcode);
        const city = await this.resolveCity(ctx, payload.city_id ?? null, payload.region_id ?? null, payload.city ?? null);

        const errors = await validateAddressForCountry({
            first_name: firstName,
            last_name: lastName,
            address_line_1: payload.address_line_1,
            city,
            region_id: payload.region_id ?? null,
            region_text: payload.region_text ?? null,
            postcode,
            country,
            phone,
            iran_extension: payload.iran_extension,
        });
        throwIfErrors(withSelfErrors(errors, self), ctx.i18n);

        const customerIdNum = Number(customer.id);
        const fields = {
            labelKind: payload.label_kind ?? null,
            label: blank(payload.label),
            firstName: firstName as string,
            lastName: lastName as string,
            company: blank(payload.company),
            addressLine1: payload.address_line_1,
            addressLine2: blank(payload.address_line_2),
            city: city as string,
            cityId: payload.city_id ?? null,
            regionId: payload.region_id ?? null,
            regionText: payload.region_text ?? null,
            postcode,
            plaque: digitsOnly(payload.plaque),
            unit: digitsOnly(payload.unit),
            country,
            phone,
            latitude: payload.latitude ?? null,
            longitude: payload.longitude ?? null,
        };

        const { address, created } = await withTenantTransaction(async (trx) => {
            /** Serialize concurrent saves of one shopper so the limit + duplicate checks hold. */
            await trx.from("customers").where("id", customerIdNum).forUpdate().first();
            if (self) await fillProfileName(customer, self.profileFill, trx);
            const siblings = await CustomerAddress.query({ client: trx }).where("customer_id", customerIdNum).where("kind", kind);

            const duplicate = siblings.find((row) => sameAddress(row, fields));
            if (duplicate) {
                duplicate.useTransaction(trx);
                if (payload.label_kind !== undefined) duplicate.labelKind = fields.labelKind;
                if (payload.label !== undefined) duplicate.label = fields.label;
                if (payload.is_default === true && !duplicate.isDefault) {
                    await this.clearSiblingDefaults(trx, customerIdNum, kind);
                    duplicate.isDefault = true;
                }
                await duplicate.save();
                return { address: duplicate, created: false };
            }

            const total = await CustomerAddress.query({ client: trx }).where("customer_id", customerIdNum).count("* as total");
            if (Number((total[0]?.$extras as { total?: string } | undefined)?.total ?? 0) >= ADDRESS_BOOK_LIMIT) {
                throw new AddressRuleException(
                    "E_ADDRESS_LIMIT_REACHED",
                    ctx.i18n.t(
                        "messages.errors.addresses.limit_reached",
                        { limit: ADDRESS_BOOK_LIMIT },
                        `You can keep up to ${ADDRESS_BOOK_LIMIT} addresses`,
                    ),
                    422,
                    { limit: ADDRESS_BOOK_LIMIT },
                );
            }

            const makeDefault = payload.is_default === true || !siblings.some((row) => row.isDefault);
            if (makeDefault) await this.clearSiblingDefaults(trx, customerIdNum, kind);

            const row = await CustomerAddress.create(
                { customerId: customerIdNum, kind, ...fields, isDefault: makeDefault },
                { client: trx },
            );
            if (country === "IR" && payload.iran_extension) {
                await this.writeIranProfile(trx, customerIdNum, payload.iran_extension);
            }
            return { address: row, created: true };
        });

        ctx.response.status(created ? 201 : 200);
        return {
            data: new CustomerAddressTransformer(address).toObject(),
            meta: { field_metadata: this.fieldMetadataFor(country) },
        };
    }

    async update(ctx: HttpContext) {
        const customer = await this.requireCustomer(ctx);
        const address = await this.findOwned(ctx, customer, ctx.params.id);
        const payload = await ctx.request.validateUsing(addressUpdateValidator);

        const country = payload.country.toUpperCase();
        /** "I'm the recipient": the recipient becomes the shopper's own profile name + phone. */
        const self =
            payload.recipient_is_self === true
                ? resolveSelfRecipient(customer, ctx.auth.getUserOrFail(), {
                      firstName: payload.first_name,
                      lastName: payload.last_name,
                      phone: payload.phone,
                  })
                : null;
        const phone = self ? this.normalizePhone(ctx, self.phone, country) : this.patchedPhone(ctx, payload.phone, country);
        const regionId = payload.region_id === undefined ? address.regionId : payload.region_id;
        const cityId = payload.city_id === undefined ? address.cityId : payload.city_id;
        const city =
            payload.city_id !== undefined || payload.city !== undefined
                ? await this.resolveCity(
                      ctx,
                      cityId === null ? null : Number(cityId),
                      regionId === null ? null : Number(regionId),
                      payload.city ?? null,
                  )
                : address.city;
        const postcode = payload.postcode === undefined ? address.postcode : digitsOnly(payload.postcode);

        const firstName = self ? self.firstName : (payload.first_name ?? address.firstName);
        const lastName = self ? self.lastName : (payload.last_name ?? address.lastName);
        const errors = await validateAddressForCountry({
            first_name: firstName,
            last_name: lastName,
            address_line_1: payload.address_line_1 ?? address.addressLine1,
            city,
            region_id: regionId,
            region_text: payload.region_text ?? address.regionText,
            postcode,
            phone: phone === undefined ? address.phone : phone,
            country,
            iran_extension: payload.iran_extension,
        });
        throwIfErrors(withSelfErrors(errors, self), ctx.i18n);

        const customerIdNum = Number(customer.id);
        await withTenantTransaction(async (trx) => {
            if (payload.is_default === true && !address.isDefault) {
                await this.clearSiblingDefaults(trx, customerIdNum, address.kind);
            }
            if (self) await fillProfileName(customer, self.profileFill, trx);

            address.useTransaction(trx);
            if (payload.label_kind !== undefined) address.labelKind = payload.label_kind ?? null;
            if (payload.label !== undefined) address.label = blank(payload.label);
            if (self) {
                address.firstName = firstName as string;
                address.lastName = lastName as string;
            } else {
                if (payload.first_name !== undefined) address.firstName = payload.first_name;
                if (payload.last_name !== undefined) address.lastName = payload.last_name;
            }
            if (payload.company !== undefined) address.company = blank(payload.company);
            if (payload.address_line_1 !== undefined) address.addressLine1 = payload.address_line_1;
            if (payload.address_line_2 !== undefined) address.addressLine2 = blank(payload.address_line_2);
            address.city = city as string;
            address.cityId = cityId ?? null;
            address.regionId = regionId ?? null;
            if (payload.region_text !== undefined) address.regionText = payload.region_text ?? null;
            address.postcode = postcode;
            if (payload.plaque !== undefined) address.plaque = digitsOnly(payload.plaque);
            if (payload.unit !== undefined) address.unit = digitsOnly(payload.unit);
            if (payload.latitude !== undefined) address.latitude = payload.latitude ?? null;
            if (payload.longitude !== undefined) address.longitude = payload.longitude ?? null;
            address.country = country;
            if (phone !== undefined) address.phone = phone;
            if (payload.is_default === true) address.isDefault = true;
            await address.save();
            if (country === "IR" && payload.iran_extension) {
                await this.writeIranProfile(trx, customerIdNum, payload.iran_extension);
            }
        });

        return {
            data: new CustomerAddressTransformer(address).toObject(),
            meta: { field_metadata: this.fieldMetadataFor(country) },
        };
    }

    /** `POST /api/v1/account/addresses/:id/default` — make this the default of its kind. */
    async setDefault(ctx: HttpContext) {
        const customer = await this.requireCustomer(ctx);
        const address = await this.findOwned(ctx, customer, ctx.params.id);
        if (!address.isDefault) {
            await withTenantTransaction(async (trx) => {
                await this.clearSiblingDefaults(trx, Number(customer.id), address.kind);
                address.useTransaction(trx);
                address.isDefault = true;
                await address.save();
            });
        }
        return {
            data: new CustomerAddressTransformer(address).toObject(),
            meta: { field_metadata: this.fieldMetadataFor(address.country) },
        };
    }

    /**
     * Delete an address. When it was the default, the most recently used (then newest) remaining
     * address of the same kind becomes the default, so a shopper with addresses always has one.
     */
    async destroy(ctx: HttpContext) {
        const customer = await this.requireCustomer(ctx);
        const address = await this.findOwned(ctx, customer, ctx.params.id);
        await withTenantTransaction(async (trx) => {
            const wasDefault = address.isDefault;
            const kind = address.kind;
            address.useTransaction(trx);
            await address.delete();
            if (!wasDefault) return;
            const next = await CustomerAddress.query({ client: trx })
                .where("customer_id", Number(customer.id))
                .where("kind", kind)
                .orderByRaw("last_used_at DESC NULLS LAST")
                .orderBy("id", "desc")
                .first();
            if (next) {
                next.useTransaction(trx);
                next.isDefault = true;
                await next.save();
            }
        });
        return ctx.response.noContent();
    }

    private async requireCustomer(ctx: HttpContext): Promise<Customer> {
        const user = ctx.auth.getUserOrFail();
        await user.load("customer");
        const customer = user.customer;
        if (!customer) {
            throw new Exception("Customer profile missing", { status: 404, code: "E_CUSTOMER_MISSING" });
        }
        return customer;
    }

    /** The account owner's name and phone, the recipient defaults for a new address. */
    private async ownerContact(ctx: HttpContext, customer: Customer) {
        const user = ctx.auth.getUserOrFail();
        return {
            firstName: blank(customer.firstName),
            lastName: blank(customer.lastName),
            phone: blank(customer.phone) ?? blank(user.phone),
        };
    }

    private async findOwned(ctx: HttpContext, customer: Customer, id: unknown): Promise<CustomerAddress> {
        const numericId = Number(id);
        const address = Number.isSafeInteger(numericId)
            ? await CustomerAddress.query().where("id", numericId).where("customer_id", Number(customer.id)).first()
            : null;
        if (!address) {
            throw new Exception(ctx.i18n.t("messages.errors.addresses.not_found", {}, "Address not found"), {
                status: 404,
                code: "E_NOT_FOUND",
            });
        }
        return address;
    }

    /** A PATCH's phone: left out → unchanged (`undefined`), `null` → cleared, else normalized. */
    private patchedPhone(ctx: HttpContext, raw: string | null | undefined, country: string): string | null | undefined {
        if (raw === undefined) return undefined;
        if (raw === null) return null;
        return this.normalizePhone(ctx, raw, country);
    }

    /**
     * Normalize a recipient phone (Persian digits accepted). For Iran the number must be a mobile
     * (`+989…`), the one a courier can call; anything unparseable is a field error, not a 500.
     */
    private normalizePhone(ctx: HttpContext, raw: string | null | undefined, country: string): string | null {
        const value = blank(raw ?? null);
        if (value === null) return null;
        const invalid = (): never =>
            throwIfErrors([{ field: "phone", rule: "format", message: "phone is not a valid mobile number" }], ctx.i18n) as never;
        let normalized: string;
        try {
            normalized = phoneService.normalize(value, country);
        } catch (error) {
            if (error instanceof PhoneNormalizationError) return invalid();
            throw error;
        }
        if (country === "IR" && !/^\+989\d{9}$/.test(normalized)) return invalid();
        return normalized;
    }

    /**
     * The city text to store. With a `city_id`, the city must be a child of the chosen province
     * (`region_id`); its name (in the request's language, Persian as fallback) fills `city` when the
     * form did not send one.
     */
    private async resolveCity(
        ctx: HttpContext,
        cityId: number | null,
        regionId: number | null,
        city: string | null,
    ): Promise<string | null> {
        const typed = blank(city);
        if (cityId === null) return typed;
        const row = await Region.query().where("id", cityId).preload("translations").first();
        if (!row || row.parentId === null || regionId === null || Number(row.parentId) !== regionId) {
            const error: CountryValidationError = {
                field: "city_id",
                rule: "mismatch",
                message: "city does not belong to the province",
            };
            throwIfErrors([error], ctx.i18n);
        }
        if (typed) return typed;
        const names = row!.translations ?? [];
        const name = names.find((t) => t.locale === ctx.i18n.locale) ?? names.find((t) => t.locale === "fa") ?? names[0];
        return name?.name ?? null;
    }

    private async writeIranProfile(
        trx: TransactionClientContract,
        customerId: number,
        extension: NonNullable<Awaited<ReturnType<typeof addressCreateValidator.validate>>["iran_extension"]>,
    ): Promise<void> {
        await CustomerIranProfile.updateOrCreate(
            { customerId },
            {
                customerId,
                nationalId: extension.national_id ?? null,
                corporateNationalId: extension.corporate_national_id ?? null,
                economicCode: extension.economic_code ?? null,
                legalCompanyNameFa: extension.legal_company_name_fa ?? null,
                vatTaxpayerStatus: extension.vat_taxpayer_status ?? null,
            },
            { client: trx },
        );
    }

    private async clearSiblingDefaults(trx: TransactionClientContract, customerId: number, kind: string): Promise<void> {
        await trx
            .from("customer_addresses")
            .where("customer_id", customerId)
            .where("kind", kind)
            .where("is_default", true)
            .update({ is_default: false });
    }

    /**
     * Pattern 4: convert the rules-layer camelCase keys (`labelKey`, `valuesEndpoint`, `inputMode`)
     * to the snake_case shape the public API contract advertises. The internal type stays
     * idiomatic TypeScript; the boundary translates.
     */
    private fieldMetadataFor(country: string) {
        const source = rulesFor(country).fieldMetadata;
        const out: Record<string, Record<string, unknown>> = {};
        for (const [field, meta] of Object.entries(source)) {
            const entry: Record<string, unknown> = { label_key: meta.labelKey };
            if (meta.pattern !== undefined) entry.pattern = meta.pattern;
            if (meta.inputMode !== undefined) entry.input_mode = meta.inputMode;
            if (meta.valuesEndpoint !== undefined) entry.values_endpoint = meta.valuesEndpoint;
            if (meta.optional !== undefined) entry.optional = meta.optional;
            out[field] = entry;
        }
        return out;
    }
}

/** Two addresses are the same delivery point when every field a courier reads matches. */
function sameAddress(
    row: CustomerAddress,
    fields: {
        firstName: string;
        lastName: string;
        addressLine1: string;
        addressLine2: string | null;
        city: string;
        regionId: number | null;
        postcode: string | null;
        plaque: string | null;
        unit: string | null;
        country: string;
        phone: string | null;
    },
): boolean {
    const norm = (value: unknown) => (value === null || value === undefined ? "" : String(value).trim());
    return (
        norm(row.firstName) === norm(fields.firstName) &&
        norm(row.lastName) === norm(fields.lastName) &&
        norm(row.addressLine1) === norm(fields.addressLine1) &&
        norm(row.addressLine2) === norm(fields.addressLine2) &&
        norm(row.city) === norm(fields.city) &&
        norm(row.regionId) === norm(fields.regionId) &&
        norm(row.postcode) === norm(fields.postcode) &&
        norm(row.plaque) === norm(fields.plaque) &&
        norm(row.unit) === norm(fields.unit) &&
        norm(row.country) === norm(fields.country) &&
        norm(row.phone) === norm(fields.phone)
    );
}
