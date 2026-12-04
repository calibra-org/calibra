import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

import { findReservedSlugTenants } from "#services/platform/reserved_slug_audit";

/**
 * API-process only (`environment: ["web"]` in `adonisrc.ts`): once at boot, warn about shops created
 * before their slug became a reserved platform label. Such a shop's storefront host
 * (`<slug>.<shop apex>`) is a platform host now, so the edge, the TLS gate and host resolution no
 * longer serve it as a shop; the operator renames it. Read-only, never fails the boot.
 */
if (!app.inTest) {
    app.ready(async () => {
        try {
            const tenants = await findReservedSlugTenants();
            if (tenants.length > 0) {
                logger.warn(
                    { tenants },
                    `reserved-slugs: ${tenants.length} shop(s) use a reserved platform label as their slug (${tenants
                        .map((tenant) => tenant.slug)
                        .join(", ")}); their <slug> storefront host is not served as a shop — rename them`,
                );
            }
        } catch (err) {
            logger.warn({ err }, "reserved-slugs: the startup check could not run");
        }
    });
}
