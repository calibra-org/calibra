import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { adminWriteLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminPostsController = () => import("#controllers/admin/posts_controller");
const AdminPostDraftsController = () => import("#controllers/admin/post_drafts_controller");
const AdminPostCategoriesController = () => import("#controllers/admin/post_categories_controller");
const AdminPostTagsController = () => import("#controllers/admin/post_tags_controller");

/** A post id in a path: a positive integer without leading zeros (blog spec §3.2.2). */
const POST_ID = /^[1-9]\d{0,17}$/;

/**
 * Admin Posts «نوشته‌ها» (blog spec §3.2): staff and up (`content.manage`). The publish family
 * (publish, unschedule, visibility, version restore, pin order) adds a per-route `posts.publish`
 * gate that also refuses every AI connection (`mcp: "refuse"`). Other changes that reach shoppers of
 * a live or scheduled post (live meta, trash, bulk items) are checked for `posts.publish` in the
 * service (§3.2.1). The literal routes come before `/posts/:id` (and `reorder` before
 * `/post-categories/:id`). The taxonomy (categories, tags) is staff and up too.
 */
const publishGate = () => middleware.member({ can: "posts.publish", mcp: "refuse" });

router
    .group(() => {
        router.get("/posts", [AdminPostsController, "index"]).as("admin.posts.index");
        router.get("/posts/counts", [AdminPostsController, "counts"]).as("admin.posts.counts");
        router.get("/posts/slug-check", [AdminPostsController, "slugCheck"]).as("admin.posts.slug_check");
        router.post("/posts", [AdminPostsController, "store"]).as("admin.posts.store").use(adminWriteLimiter);
        router.post("/posts/bulk", [AdminPostsController, "bulk"]).as("admin.posts.bulk").use(adminWriteLimiter);
        router
            .post("/posts/pins/reorder", [AdminPostsController, "reorderPins"])
            .as("admin.posts.pins.reorder")
            .use([publishGate(), adminWriteLimiter]);
        router.get("/posts/:id", [AdminPostsController, "show"]).as("admin.posts.show").where("id", POST_ID);
        router
            .patch("/posts/:id", [AdminPostsController, "update"])
            .as("admin.posts.update")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .put("/posts/:id/draft", [AdminPostDraftsController, "draft"])
            .as("admin.posts.draft")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .post("/posts/:id/draft/discard", [AdminPostDraftsController, "discard"])
            .as("admin.posts.draft.discard")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .post("/posts/:id/publish", [AdminPostDraftsController, "publish"])
            .as("admin.posts.publish")
            .where("id", POST_ID)
            .use([publishGate(), adminWriteLimiter]);
        router
            .delete("/posts/:id/schedule", [AdminPostDraftsController, "unschedule"])
            .as("admin.posts.unschedule")
            .where("id", POST_ID)
            .use([publishGate(), adminWriteLimiter]);
        router
            .post("/posts/:id/visibility", [AdminPostDraftsController, "visibility"])
            .as("admin.posts.visibility")
            .where("id", POST_ID)
            .use([publishGate(), adminWriteLimiter]);
        router
            .post("/posts/:id/preview-token", [AdminPostDraftsController, "previewToken"])
            .as("admin.posts.preview_token")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .get("/posts/:id/versions", [AdminPostDraftsController, "versions"])
            .as("admin.posts.versions.index")
            .where("id", POST_ID);
        router
            .get("/posts/:id/versions/:versionId", [AdminPostDraftsController, "version"])
            .as("admin.posts.versions.show")
            .where("id", POST_ID)
            .where("versionId", POST_ID);
        router
            .post("/posts/:id/versions/:versionId/restore", [AdminPostDraftsController, "restore"])
            .as("admin.posts.versions.restore")
            .where("id", POST_ID)
            .where("versionId", POST_ID)
            .use([publishGate(), adminWriteLimiter]);
        router
            .post("/posts/:id/duplicate", [AdminPostsController, "duplicate"])
            .as("admin.posts.duplicate")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .delete("/posts/:id", [AdminPostsController, "destroy"])
            .as("admin.posts.destroy")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .post("/posts/:id/restore", [AdminPostsController, "restore"])
            .as("admin.posts.restore")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .delete("/posts/:id/permanent", [AdminPostsController, "permanent"])
            .as("admin.posts.permanent")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .get("/posts/:id/references", [AdminPostsController, "references"])
            .as("admin.posts.references")
            .where("id", POST_ID);

        router.get("/post-categories", [AdminPostCategoriesController, "index"]).as("admin.post_categories.index");
        router
            .post("/post-categories", [AdminPostCategoriesController, "store"])
            .as("admin.post_categories.store")
            .use(adminWriteLimiter);
        router
            .post("/post-categories/reorder", [AdminPostCategoriesController, "reorder"])
            .as("admin.post_categories.reorder")
            .use(adminWriteLimiter);
        router
            .patch("/post-categories/:id", [AdminPostCategoriesController, "update"])
            .as("admin.post_categories.update")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .delete("/post-categories/:id", [AdminPostCategoriesController, "destroy"])
            .as("admin.post_categories.destroy")
            .where("id", POST_ID)
            .use(adminWriteLimiter);

        router.get("/post-tags", [AdminPostTagsController, "index"]).as("admin.post_tags.index");
        router.post("/post-tags", [AdminPostTagsController, "store"]).as("admin.post_tags.store").use(adminWriteLimiter);
        router
            .patch("/post-tags/:id", [AdminPostTagsController, "update"])
            .as("admin.post_tags.update")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .delete("/post-tags/:id", [AdminPostTagsController, "destroy"])
            .as("admin.post_tags.destroy")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
        router
            .post("/post-tags/:id/merge", [AdminPostTagsController, "merge"])
            .as("admin.post_tags.merge")
            .where("id", POST_ID)
            .use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin")
    .use(staffGate({ can: "content.manage" }));
