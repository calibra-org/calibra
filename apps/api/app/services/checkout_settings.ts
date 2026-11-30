import SettingsService from "#services/settings_service";

/** Settings storage group for the shop's checkout + account rules. */
export const CHECKOUT_SETTINGS_GROUP = "checkout";

export const CHECKOUT_SETTINGS_DEFAULTS = {
    /**
     * A guest buyer verifies their mobile with a one-time code inside checkout and the purchase
     * signs them up (or into the account that already owns the number). Off → today's guest-only
     * checkout, no code asked.
     */
    guestAutoAccount: true,
} as const;

export interface CheckoutSettings {
    guestAutoAccount: boolean;
}

/** The active shop's checkout settings, falling back to the defaults for unset keys. */
export async function readCheckoutSettings(): Promise<CheckoutSettings> {
    const values = await new SettingsService().all(CHECKOUT_SETTINGS_GROUP);
    const guestAutoAccount =
        typeof values.guest_auto_account === "boolean" ? values.guest_auto_account : CHECKOUT_SETTINGS_DEFAULTS.guestAutoAccount;
    return { guestAutoAccount };
}
