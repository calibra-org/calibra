import router from "@adonisjs/core/services/router";

import AttributesController from "#controllers/catalog/attributes_controller";
import BrandsController from "#controllers/catalog/brands_controller";
import CategoriesController from "#controllers/catalog/categories_controller";
import ProductsController from "#controllers/catalog/products_controller";
import ReviewsController from "#controllers/catalog/reviews_controller";
import SearchController from "#controllers/catalog/search_controller";
import TagsController from "#controllers/catalog/tags_controller";
import { middleware } from "#start/kernel";
import { reviewVoteLimiter } from "#start/limiter";

router
    .group(() => {
        router.get("/products", [ProductsController, "index"]).as("catalog.products.index");
        router.get("/products/facets", [ProductsController, "facets"]).as("catalog.products.facets");
        router.get("/products/batch", [ProductsController, "batch"]).as("catalog.products.batch");
        router.get("/products/:slug", [ProductsController, "show"]).as("catalog.products.show");
        router.get("/products/:id/variations", [ProductsController, "variations"]).as("catalog.products.variations");
        router.get("/products/:id/reviews", [ReviewsController, "index"]).as("catalog.reviews.index");
        router.post("/products/:id/reviews", [ReviewsController, "store"]).as("catalog.reviews.store");
        /** "Was this review helpful?" — members only (guests 401), auth runs before the per-shopper limiter. */
        router
            .put("/products/:id/reviews/:review_id/vote", [ReviewsController, "vote"])
            .as("catalog.reviews.vote")
            .use([middleware.auth({ guards: ["api"] }), reviewVoteLimiter]);
        router
            .delete("/products/:id/reviews/:review_id/vote", [ReviewsController, "unvote"])
            .as("catalog.reviews.unvote")
            .use([middleware.auth({ guards: ["api"] }), reviewVoteLimiter]);

        router.get("/search/suggest", [SearchController, "suggest"]).as("catalog.search.suggest");

        router.get("/categories", [CategoriesController, "index"]).as("catalog.categories.index");
        router.get("/categories/:slug", [CategoriesController, "show"]).as("catalog.categories.show");

        router.get("/tags", [TagsController, "index"]).as("catalog.tags.index");
        router.get("/brands", [BrandsController, "index"]).as("catalog.brands.index");

        router.get("/attributes", [AttributesController, "index"]).as("catalog.attributes.index");
        router.get("/attributes/:id/terms", [AttributesController, "terms"]).as("catalog.attributes.terms");
    })
    .prefix("/api/v1");
