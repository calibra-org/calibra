import router from "@adonisjs/core/services/router";

import { mediaImportLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminMediaController = () => import("#controllers/admin/media_controller");
const AdminMediaFoldersController = () => import("#controllers/admin/media_folders_controller");

/**
 * Media library admin endpoints. Locked behind `auth` + `admin`; matches the convention used by
 * the orders / coupons / customers routes (the catalog routes are an existing oversight tracked
 * separately).
 *
 * The `/months` collection route sits above the `/:id` show route so the parameter binding
 * doesn't greedily catch the literal segment.
 */
router
    .group(() => {
        router.get("/", [AdminMediaController, "index"]).as("admin.media.index");
        router.get("/months", [AdminMediaController, "months"]).as("admin.media.months");
        router.get("/overview", [AdminMediaFoldersController, "overview"]).as("admin.media.overview");
        router.post("/move", [AdminMediaFoldersController, "move"]).as("admin.media.move");
        router.post("/folders", [AdminMediaFoldersController, "store"]).as("admin.media.folders.store");
        router.post("/folders/reorder", [AdminMediaFoldersController, "reorder"]).as("admin.media.folders.reorder");
        router.patch("/folders/:id", [AdminMediaFoldersController, "update"]).as("admin.media.folders.update");
        router.delete("/folders/:id", [AdminMediaFoldersController, "destroy"]).as("admin.media.folders.destroy");
        router.post("/", [AdminMediaController, "store"]).as("admin.media.store");
        /** Every import is a server-side fetch and decode: 30 an hour per shop (`docs/mcp.md` §7.5). */
        router.post("/import", [AdminMediaController, "import"]).as("admin.media.import").use(mediaImportLimiter);
        router.get("/:id", [AdminMediaController, "show"]).as("admin.media.show");
        router.get("/:id/references", [AdminMediaController, "references"]).as("admin.media.references");
        router.patch("/:id", [AdminMediaController, "update"]).as("admin.media.update");
        router.delete("/:id", [AdminMediaController, "destroy"]).as("admin.media.destroy");
    })
    .prefix("/api/v1/admin/media")
    .use(staffGate({ can: "content.manage" }));
