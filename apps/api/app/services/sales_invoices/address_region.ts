import Region from "#models/region";
import type { SalesInvoiceAddress } from "#models/sales_invoice";
import { pickTranslation } from "#transformers/i18n_helpers";

/** The province of a delivery address by name, else the text it was typed with. */
export async function addressRegionName(address: SalesInvoiceAddress | null, locale: string): Promise<string | null> {
    if (address === null) return null;
    if (address.region_id === null) return address.region_text;
    const region = await Region.query().where("id", address.region_id).preload("translations").first();
    return region ? (pickTranslation(region.translations, locale)?.name ?? region.code) : address.region_text;
}

/** An address as the admin reads answer it: the stored snapshot plus its province by name (`region`). */
export async function addressWithRegion(address: SalesInvoiceAddress | null, locale: string) {
    return address === null ? null : { ...address, region: await addressRegionName(address, locale) };
}
