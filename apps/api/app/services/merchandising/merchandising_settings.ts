import SettingsService from "#services/settings_service";

/** Settings group holding the shop's merchandising switches (`/admin/settings/merchandising`). */
export const MERCHANDISING_SETTINGS_GROUP = "merchandising";

/**
 * Defaults: a new shop shows automatic content until it curates something — today's on-sale
 * products in the deals rail and on `/deals`, and the automatic picks where no home collection is
 * live. The owner can turn either fallback off (Deals / Collections screens).
 */
export const MERCHANDISING_DEFAULTS = {
    dealsFallback: true,
    collectionsFallback: true,
} as const;

export interface MerchandisingSettings {
    dealsFallback: boolean;
    collectionsFallback: boolean;
}

const settings = new SettingsService();

export async function readMerchandisingSettings(): Promise<MerchandisingSettings> {
    const [dealsFallback, collectionsFallback] = await Promise.all([
        settings.get<boolean>(MERCHANDISING_SETTINGS_GROUP, "deals_fallback", MERCHANDISING_DEFAULTS.dealsFallback),
        settings.get<boolean>(MERCHANDISING_SETTINGS_GROUP, "collections_fallback", MERCHANDISING_DEFAULTS.collectionsFallback),
    ]);
    return { dealsFallback: dealsFallback !== false, collectionsFallback: collectionsFallback !== false };
}
