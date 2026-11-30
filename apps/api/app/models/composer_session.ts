import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { ComposerSessionSchema } from "#database/schema";
import User from "#models/user";

/** An editor session on the shop domain (hashed token, idle + absolute expiry, revocable). */
export default class ComposerSession extends ComposerSessionSchema {
    static table = "composer_sessions";

    @belongsTo(() => User, { foreignKey: "userId" })
    declare user: BelongsTo<typeof User>;
}
