import { describe, expect, it } from "vitest";

import { createShopRoutes } from "./storefront";
import { findRoute, flattenRoutes } from "./table";

const routes = createShopRoutes();

describe("the storefront route table", () => {
    it("declares the blog index, its pages, a post and the post preview", () => {
        expect(routes.blog.generate()).toBe("/blog");
        expect(routes.blogPage.generate({ page: 2 })).toBe("/blog/page/2");
        expect(routes.post.generate({ id: "راهنمای-خرید" })).toBe(`/blog/${encodeURIComponent("راهنمای-خرید")}`);
        expect(routes.postPreview.generate({ id: 12 }, { t: "v1.12.1.abc" })).toBe("/blog/_preview/12?t=v1.12.1.abc");
    });

    it("spells the blog folders the way both template trees name them", () => {
        expect(routes.post.directory).toBe("/blog/[id]");
        expect(routes.blogPage.directory).toBe("/blog/page/[page]");
        expect(routes.postPreview.directory).toBe("/blog/_preview/[id]");
    });

    it("matches a blog path to its own entry, never a post", () => {
        const all = flattenRoutes(routes);
        expect(findRoute(all, "/blog/page/3")?.route.template).toBe("/blog/page/:page");
        expect(findRoute(all, "/blog/_preview/4")?.route.template).toBe("/blog/_preview/:id");
        expect(findRoute(all, "/blog/my-post")?.route.template).toBe("/blog/:id");
        expect(findRoute(all, "/blog")?.route.template).toBe("/blog");
    });
});
