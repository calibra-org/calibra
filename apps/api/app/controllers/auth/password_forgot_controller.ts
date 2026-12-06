import type { HttpContext } from "@adonisjs/core/http";

import User from "#models/user";
import { sendAccountLink } from "#services/messaging/account_emails";
import { passwordForgotValidator } from "#validators/auth/password_validator";

const TOKEN_TTL_MINUTES = 60;

export default class PasswordForgotController {
    /**
     * Always returns 200, even when the email is unknown — leaking which addresses are registered
     * lets attackers enumerate accounts. When the email matches a live shopper of this shop a
     * single-use token is minted (digest only at rest) and the storefront reset link is emailed
     * through the messaging engine. Staff reset through their account (`/api/v1/staff/auth/password/*`);
     * a membership row has no email, so it never matches. The token is never logged; in development
     * read it from Mailpit.
     */
    async handle(ctx: HttpContext) {
        const { email } = await ctx.request.validateUsing(passwordForgotValidator);

        const user = (await User.query().where("email", email).where("role", "customer").first()) as User | null;
        if (user && !user.deletedAt) {
            await sendAccountLink(user, "reset", TOKEN_TTL_MINUTES);
        }

        return { message: "If the email matches an account, a reset link has been sent." };
    }
}
