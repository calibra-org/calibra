import { SignupConsoleService } from "#services/platform/signup_console_service";

/**
 * `GET /api/v1/platform/signup/settings` — the self-serve signup settings the api is running with.
 * Read-only on purpose: signup is switched by env (`SIGNUP_MODE` and the other `SIGNUP_*` keys, plus
 * `SMS_DRIVER`) so turning it on is a deliberate server change, never a stray console click.
 */
export default class PlatformSignupSettingsController {
    async show() {
        return { data: SignupConsoleService.settings() };
    }
}
