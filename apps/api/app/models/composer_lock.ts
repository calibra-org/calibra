import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { ComposerLockSchema } from "#database/schema";
import User from "#models/user";

/** The soft edit lock of one tenant × template (live while its heartbeat is < 60s old). */
export default class ComposerLock extends ComposerLockSchema {
    static table = "composer_locks";

    @belongsTo(() => User, { foreignKey: "userId" })
    declare user: BelongsTo<typeof User>;
}
