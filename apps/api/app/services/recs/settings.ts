import SettingsService from "#services/settings_service";

/** Settings group holding the shop's recommendation switches (`/admin/settings/recommendations`). */
export const RECOMMENDATIONS_SETTINGS_GROUP = "recommendations";

/**
 * Defaults (owner decision D-Q3, `docs/recommendations-reference.md`): personalization is ON for every
 * shop; the owner can switch it off in the shop's settings. The platform rollout still decides
 * whether a shop's personal mode is live yet (`#services/recs/rollout`).
 */
export const RECOMMENDATIONS_DEFAULTS = {
    personalization: true,
} as const;

export interface RecommendationsSettings {
    personalization: boolean;
}

const settings = new SettingsService();

/** The current shop's recommendation settings (tenant context required). */
export async function readRecommendationsSettings(): Promise<RecommendationsSettings> {
    const personalization = await settings.get<boolean>(
        RECOMMENDATIONS_SETTINGS_GROUP,
        "personalization",
        RECOMMENDATIONS_DEFAULTS.personalization,
    );
    return { personalization: personalization !== false };
}
