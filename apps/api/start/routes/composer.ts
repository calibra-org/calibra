import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import {
    adminWriteLimiter,
    composerExchangeLimiter,
    composerHandoffLimiter,
    composerHeartbeatLimiter,
    composerMediaLimiter,
    composerPublishLimiter,
    composerWriteLimiter,
} from "#start/limiter";

const SessionsController = () => import("#controllers/composer/sessions_controller");
const DesignController = () => import("#controllers/composer/design_controller");
const VersionsController = () => import("#controllers/composer/versions_controller");
const LockController = () => import("#controllers/composer/lock_controller");
const LibraryController = () => import("#controllers/composer/library_controller");
const LegacyBannersController = () => import("#controllers/composer/legacy_banners_controller");
const StorefrontDesignController = () => import("#controllers/storefront/design_controller");
const AdminComposerController = () => import("#controllers/admin/composer_controller");
const AdminStaffController = () => import("#controllers/admin/staff_controller");

/**
 * The storefront Composer (spec: `apps/web/docs/composer.md`).
 *
 * - `/api/v1/composer/*` — the editor surface, reached only through the shop's editor BFF. The
 *   handoff exchange is public (the token is the credential); everything else runs behind
 *   `composerSession` (session + tenant + permission re-checked on every request), writes also need
 *   the lock and the current revision (checked in the controllers) and carry per-session limits.
 * - `/api/v1/storefront/design` — the published design for shoppers (public, cached).
 * - `/api/v1/admin/composer/*`, `/api/v1/admin/staff*` — the admin entry point and staff grants.
 */
router
    .group(() => {
        router.post("/sessions", [SessionsController, "store"]).as("composer.sessions.store").use(composerExchangeLimiter);

        router
            .group(() => {
                router.get("/session", [SessionsController, "show"]).as("composer.session.show");
                router.delete("/session", [SessionsController, "destroy"]).as("composer.session.destroy");

                router.get("/design", [DesignController, "show"]).as("composer.design.show");
                router.put("/design", [DesignController, "update"]).as("composer.design.update").use(composerWriteLimiter);
                router
                    .post("/design/discard", [DesignController, "discard"])
                    .as("composer.design.discard")
                    .use(composerWriteLimiter);
                router.post("/publish", [DesignController, "publish"]).as("composer.publish").use(composerPublishLimiter);

                router.get("/versions", [VersionsController, "index"]).as("composer.versions.index");
                router.get("/versions/:id", [VersionsController, "show"]).as("composer.versions.show");
                router
                    .post("/versions/:id/restore", [VersionsController, "restore"])
                    .as("composer.versions.restore")
                    .use(composerPublishLimiter);

                router.post("/lock", [LockController, "acquire"]).as("composer.lock.acquire").use(composerWriteLimiter);
                router
                    .post("/lock/heartbeat", [LockController, "heartbeat"])
                    .as("composer.lock.heartbeat")
                    .use(composerHeartbeatLimiter);
                router
                    .post("/lock/takeover", [LockController, "takeover"])
                    .as("composer.lock.takeover")
                    .use(composerWriteLimiter);
                router.delete("/lock", [LockController, "release"]).as("composer.lock.release");

                router.get("/pickers/collections", [LibraryController, "collections"]).as("composer.pickers.collections");
                router.get("/pickers/categories", [LibraryController, "categories"]).as("composer.pickers.categories");
                router.get("/samples", [LibraryController, "samples"]).as("composer.samples");
                router.get("/legacy-slides", [LegacyBannersController, "index"]).as("composer.legacy_slides");
                router.get("/media", [LibraryController, "media"]).as("composer.media.index");
                router.post("/media", [LibraryController, "upload"]).as("composer.media.store").use(composerMediaLimiter);
            })
            .use(middleware.composerSession());
    })
    .prefix("/api/v1/composer");

router.get("/api/v1/storefront/design", [StorefrontDesignController, "show"]).as("storefront.design.show");

router
    .group(() => {
        router
            .post("/composer/handoff", [AdminComposerController, "handoff"])
            .as("admin.composer.handoff")
            .use(composerHandoffLimiter);
        router.get("/composer/status", [AdminComposerController, "status"]).as("admin.composer.status");
        router.get("/staff", [AdminStaffController, "index"]).as("admin.staff.index");
        router
            .put("/staff/:id/permissions", [AdminStaffController, "updatePermissions"])
            .as("admin.staff.permissions")
            .use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
