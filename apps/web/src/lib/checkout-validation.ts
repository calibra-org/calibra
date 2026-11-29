import { asciiDigits, normalizeIranMobile } from "#/lib/phone";

/** The checkout form's fields, as typed. */
export interface CheckoutValues {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    region: string;
    city: string;
    addressLine1: string;
    addressLine2: string;
    postcode: string;
    note: string;
}

export type CheckoutField = keyof CheckoutValues | "shippingRate" | "paymentMethod";

/** A field error as a key of the `checkout.errors` message namespace. */
export type FieldErrors = Partial<Record<CheckoutField, string>>;

/**
 * Iranian postal code: exactly 10 digits (Persian/Arabic digits accepted), not starting with 0 and
 * not one digit repeated. Deliberately no stricter than that — over-eager regexes from the wild
 * reject real codes, and the API re-validates anyway.
 */
export function isIranPostcode(raw: string): boolean {
    const digits = asciiDigits(raw);
    if (raw.replace(/[\s-]/g, "").length !== digits.length) return false;
    return /^[1-9]\d{9}$/.test(digits) && !/^(\d)\1{9}$/.test(digits);
}

/** A plausible email (the API is the authority; this only catches typos like a missing `@`). */
export function isEmail(raw: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim());
}

/** Validate one field; returns an error key or `null`. */
export function validateField(field: keyof CheckoutValues, values: CheckoutValues): string | null {
    const value = values[field].trim();
    switch (field) {
        case "firstName":
        case "lastName":
        case "city":
        case "addressLine1":
            return value === "" ? "required" : null;
        case "region":
            return value === "" ? "provinceRequired" : null;
        case "phone":
            if (value === "") return "required";
            return normalizeIranMobile(value) ? null : "phone";
        case "postcode":
            if (value === "") return "required";
            return isIranPostcode(value) ? null : "postcode";
        case "email":
            return value === "" || isEmail(value) ? null : "email";
        default:
            return null;
    }
}

/** The order fields are checked in, which is also the order the form focuses the first problem. */
export const FIELD_ORDER: CheckoutField[] = [
    "firstName",
    "lastName",
    "phone",
    "email",
    "region",
    "city",
    "addressLine1",
    "postcode",
    "shippingRate",
    "paymentMethod",
];

/** Validate the whole form before submit. */
export function validateCheckout(
    values: CheckoutValues,
    options: { needsShipping: boolean; hasRate: boolean; hasMethod: boolean },
): FieldErrors {
    const errors: FieldErrors = {};
    for (const field of FIELD_ORDER) {
        if (field === "shippingRate") {
            if (options.needsShipping && values.region.trim() !== "" && !options.hasRate)
                errors.shippingRate = "shippingRequired";
        } else if (field === "paymentMethod") {
            if (!options.hasMethod) errors.paymentMethod = "paymentRequired";
        } else {
            const error = validateField(field, values);
            if (error) errors[field] = error;
        }
    }
    return errors;
}

/** Map an API validation field (`billing_address.postcode`, `region_id`, …) onto a form field. */
export function formFieldFor(apiField: string | null | undefined): CheckoutField | null {
    if (!apiField) return null;
    const leaf = apiField.replace(/^(billing|shipping)_address\./, "");
    const map: Record<string, CheckoutField> = {
        first_name: "firstName",
        last_name: "lastName",
        phone: "phone",
        email: "email",
        region_id: "region",
        city: "city",
        address_line_1: "addressLine1",
        address_line_2: "addressLine2",
        postcode: "postcode",
        customer_note: "note",
        payment_gateway_id: "paymentMethod",
        shipping_zone_method_id: "shippingRate",
    };
    return map[leaf] ?? null;
}

/** Only `http(s)` gateway URLs are followed — anything else is treated as a failed redirect. */
export function isSafeRedirect(url: string | null | undefined): url is string {
    if (!url) return false;
    try {
        const parsed = new URL(url);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
        return false;
    }
}
