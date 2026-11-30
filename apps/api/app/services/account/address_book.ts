import type CustomerAddress from "#models/customer_address";

/** How many addresses one shopper may keep. Generous for real use, a cap against scripted abuse. */
export const ADDRESS_BOOK_LIMIT = 20;

/** The delivery-point fields two address-book entries are compared on. */
export interface AddressPointFields {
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
}

/** Two addresses are the same delivery point when every field a courier reads matches. */
export function sameAddress(row: CustomerAddress, fields: AddressPointFields): boolean {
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
