import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { staffGate } from "#start/staff_routes";

const AdminReviewRepliesController = () => import("#controllers/admin/catalog/review_replies_controller");

/**
 * The shop's public reply to a product review. Publishing an AI app's draft reply is a person's
 * act: `mcp: "refuse"` (`docs/mcp.md` §3.4, §5.11).
 */
router
    .group(() => {
        router.post("/:id/reply", [AdminReviewRepliesController, "store"]).as("admin.reviews.reply.store");
        router.patch("/:id/reply", [AdminReviewRepliesController, "update"]).as("admin.reviews.reply.update");
        router.delete("/:id/reply", [AdminReviewRepliesController, "destroy"]).as("admin.reviews.reply.destroy");
        router
            .post("/:id/reply/publish", [AdminReviewRepliesController, "publish"])
            .as("admin.reviews.reply.publish")
            .use(middleware.member({ can: "catalog.manage", mcp: "refuse" }));
    })
    .prefix("/api/v1/admin/reviews")
    .use(staffGate({ can: "catalog.manage" }));
