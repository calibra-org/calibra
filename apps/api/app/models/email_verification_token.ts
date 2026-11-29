import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { EmailVerificationTokenSchema } from "#database/schema";
import User from "#models/user";

/**
 * A pending email change: the address the shopper asked for and the SHA-256 digest of the
 * single-use token mailed to it. The plaintext token is never stored.
 */
export default class EmailVerificationToken extends EmailVerificationTokenSchema {
    static table = "email_verification_tokens";

    @belongsTo(() => User, { foreignKey: "userId" })
    declare user: BelongsTo<typeof User>;
}
