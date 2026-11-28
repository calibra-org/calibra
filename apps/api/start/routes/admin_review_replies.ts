import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const AdminReviewRepliesController = () => import("#controllers/admin/catalog/review_replies_controller");

/** The shop's public reply to a product review. */
router
    .group(() => {
        router.post("/:id/reply", [AdminReviewRepliesController, "store"]).as("admin.reviews.reply.store");
        router.patch("/:id/reply", [AdminReviewRepliesController, "update"]).as("admin.reviews.reply.update");
        router.delete("/:id/reply", [AdminReviewRepliesController, "destroy"]).as("admin.reviews.reply.destroy");
    })
    .prefix("/api/v1/admin/reviews")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
