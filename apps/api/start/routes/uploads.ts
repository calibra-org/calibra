import router from "@adonisjs/core/services/router";
import { promises as fs } from "node:fs";

import { legacyObjectKey, publicUrlForKey, resolveServePath } from "#services/media_storage";

/**
 * Backward-compat route for media URLs written before media moved to object storage
 * (`…/uploads/t{tenantId}/…`). New uploads never produce these URLs — they point straight at the
 * bucket/CDN (`MEDIA_PUBLIC_URL`) — but old DB rows, cached storefront HTML and external links may
 * still reference them:
 *
 *  1. **Not yet migrated** — the file is still on the local disk: stream it, as before.
 *  2. **Migrated** (`node ace media:migrate-to-object-storage`, optionally with `--delete-local`):
 *     `301` to the object's bucket URL. The migration writes deterministic keys (see
 *     `legacyObjectKey`), so the redirect target is computed from the path alone — no tenant
 *     resolution and no DB hit on this unauthenticated hot path.
 *
 * Path traversal is rejected by {@link resolveServePath}; a path without the `t{id}/` tenant
 * segment that is not on disk 404s.
 */
router.get("/uploads/*", async ({ params, response }) => {
    const segments = Array.isArray(params["*"]) ? (params["*"] as string[]) : [];
    const absolute = resolveServePath(segments);
    if (absolute === null) return response.status(400).json({ error: "bad_path" });
    try {
        await fs.access(absolute);
        response.header("Cache-Control", "public, max-age=86400");
        return response.download(absolute);
    } catch {
        const key = legacyObjectKey(segments.join("/"));
        if (key === null) return response.status(404).json({ error: "not_found" });
        response.header("Cache-Control", "public, max-age=86400");
        return response.redirect().status(301).toPath(publicUrlForKey(key));
    }
});
