import vine from "@vinejs/vine";

const optionalText = (max: number) => vine.string().trim().maxLength(max).optional().nullable();

/**
 * `POST /storefront/sales-invoices/{token}/address` (`PublicSalesInvoiceAddressRequest`): the checkout
 * address shape. The country's own rules (`validateAddressForCountry`) say which fields it needs.
 */
export const publicSalesInvoiceAddressValidator = vine.compile(
    vine.object({
        first_name: optionalText(80),
        last_name: optionalText(80),
        address_line_1: vine.string().trim().minLength(1).maxLength(255),
        address_line_2: optionalText(255),
        city: vine.string().trim().minLength(1).maxLength(120),
        region_id: vine.number().positive().withoutDecimals().optional().nullable(),
        region_text: optionalText(200),
        postcode: optionalText(20),
        plaque: optionalText(20),
        unit: optionalText(20),
        country: vine.string().trim().fixedLength(2).optional(),
        phone: optionalText(32),
    }),
);
export type PublicSalesInvoiceAddressPayload = Awaited<ReturnType<typeof publicSalesInvoiceAddressValidator.validate>>;

/** `POST …/view` (`PublicSalesInvoiceViewRequest`): the version the page shows. */
export const publicSalesInvoiceViewValidator = vine.compile(vine.object({ version: vine.number().withoutDecimals().min(1) }));

/** `POST …/pay` (`PublicSalesInvoicePayRequest`). */
export const publicSalesInvoicePayValidator = vine.compile(
    vine.object({
        payment_gateway_id: vine.number().positive().withoutDecimals(),
        expected_version: vine.number().withoutDecimals().min(1),
    }),
);
