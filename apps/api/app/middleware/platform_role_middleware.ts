import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { PlatformError } from "#exceptions/platform_error";

/**
 * Console role gate, after `platformAuth`: `platformRole("owner")` lets only the console owner
 * through (shared Support settings: topics, teams, SLA, calendar, holidays, snippets). Anyone else
 * gets 403 `E_PLATFORM_ROLE` with the role they would need.
 */
export default class PlatformRoleMiddleware {
    async handle(ctx: HttpContext, next: NextFn, role: "owner") {
        if (ctx.platformUser?.role !== role) {
            throw new PlatformError(403, "E_PLATFORM_ROLE", "Only the console owner can change this", { required: role });
        }
        return next();
    }
}
