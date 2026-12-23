import "server-only";

/**
 * Whether the login page offers the mobile tab (phone + one-time code), read at runtime on the server.
 * On unless `ADMIN_PHONE_LOGIN=false`: owners who signed up on raayti.com have a phone and no password,
 * so the tab is their way back in. Where no code can be texted the API answers 503
 * `E_STAFF_SMS_UNAVAILABLE` instead of claiming that one was sent.
 */
export function phoneLoginEnabled(): boolean {
    return process.env.ADMIN_PHONE_LOGIN?.trim().toLowerCase() !== "false";
}
