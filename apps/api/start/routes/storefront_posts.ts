import router from "@adonisjs/core/services/router";

const StorefrontPostsController = () => import("#controllers/storefront/posts_controller");

/** A post, category or tag id in a path: a positive integer without leading zeros. */
const ID = /^[1-9]\d{0,17}$/;

/**
 * The public blog (blog spec §3.6): the signed index, list pages, one post, the taxonomy, the
 * sitemap and feed data (all cached, lazy-tenant) and the uncached draft preview. Literal routes
 * come before `/posts/:id`.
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
    })
    .prefix("/api/v1/storefront");
