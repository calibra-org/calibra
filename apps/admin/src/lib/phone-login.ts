import "server-only";

/**
 * Whether the login page offers the mobile tab (phone + one-time code). `ADMIN_PHONE_LOGIN=true`
 * turns it on, read at runtime on the server. It defaults to off because the code goes out by SMS
 * and no SMS provider is set up yet: with the tab showing, an owner would be told a code was sent and
 * never receive one. Turn it on together with a real SMS driver (and with `SIGNUP_MODE`, whose
 * handoff falls back to this tab).
 */
export function phoneLoginEnabled(): boolean {
    return process.env.ADMIN_PHONE_LOGIN?.trim().toLowerCase() === "true";
}
