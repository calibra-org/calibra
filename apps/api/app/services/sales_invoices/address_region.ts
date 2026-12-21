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
