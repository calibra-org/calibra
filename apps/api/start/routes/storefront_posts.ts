import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { postCommentLimiter, postCommentVoteLimiter } from "#start/limiter";

const StorefrontPostsController = () => import("#controllers/storefront/posts_controller");
const StorefrontPostCommentsController = () => import("#controllers/storefront/post_comments_controller");

/** A post, category or tag id in a path: a positive integer without leading zeros. */
const ID = /^[1-9]\d{0,17}$/;

/**
 * The public blog (blog spec §3.6): the signed index, list pages, one post, the taxonomy, the
 * sitemap and feed data (all cached, lazy-tenant), the uncached draft preview, and the comments.
 * Literal routes come before `/posts/:id`.
 */
router
    .group(() => {
        router.get("/posts", [StorefrontPostsController, "list"]).as("storefront.posts.list");
        router.get("/posts/index", [StorefrontPostsController, "index"]).as("storefront.posts.index");
        router.get("/posts/sitemap", [StorefrontPostsController, "sitemap"]).as("storefront.posts.sitemap");
        router.get("/posts/feed", [StorefrontPostsController, "feed"]).as("storefront.posts.feed");
        router.get("/posts/preview", [StorefrontPostsController, "preview"]).as("storefront.posts.preview");
        router.get("/posts/categories", [StorefrontPostsController, "categories"]).as("storefront.posts.categories.index");
        router
            .get("/posts/categories/:id", [StorefrontPostsController, "category"])
            .as("storefront.posts.categories.show")
            .where("id", ID);
        router.get("/posts/tags/:id", [StorefrontPostsController, "tag"]).as("storefront.posts.tags.show").where("id", ID);
        router.get("/posts/:id", [StorefrontPostsController, "show"]).as("storefront.posts.show").where("id", ID);

        /**
         * Comments «دیدگاه‌ها»: the public list (never cached, not lazy-tenant), and members-only
         * writes; `auth` runs before the per-shopper limiters, so a guest gets 401, not a budget.
         */
        const shopper = () => middleware.auth({ guards: ["api"] });
        router
            .get("/posts/:id/comments", [StorefrontPostCommentsController, "index"])
            .as("storefront.posts.comments.index")
            .where("id", ID);
        router
            .post("/posts/:id/comments", [StorefrontPostCommentsController, "store"])
            .as("storefront.posts.comments.store")
            .where("id", ID)
            .use([shopper(), postCommentLimiter]);
        router
            .patch("/posts/:id/comments/:commentId", [StorefrontPostCommentsController, "update"])
            .as("storefront.posts.comments.update")
            .where("id", ID)
            .where("commentId", ID)
            .use([shopper(), postCommentLimiter]);
        router
            .delete("/posts/:id/comments/:commentId", [StorefrontPostCommentsController, "destroy"])
            .as("storefront.posts.comments.destroy")
            .where("id", ID)
            .where("commentId", ID)
            .use([shopper(), postCommentLimiter]);
        router
            .put("/posts/:id/comments/:commentId/vote", [StorefrontPostCommentsController, "vote"])
            .as("storefront.posts.comments.vote")
            .where("id", ID)
            .where("commentId", ID)
            .use([shopper(), postCommentVoteLimiter]);
        router
            .delete("/posts/:id/comments/:commentId/vote", [StorefrontPostCommentsController, "unvote"])
            .as("storefront.posts.comments.unvote")
            .where("id", ID)
            .where("commentId", ID)
            .use([shopper(), postCommentVoteLimiter]);
    })
    .prefix("/api/v1/storefront");
