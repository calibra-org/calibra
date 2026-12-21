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

    it("declares the category and tag archives with their later pages", () => {
        expect(routes.blogCategory.generate({ id: "موبایل" })).toBe(`/blog/category/${encodeURIComponent("موبایل")}`);
        expect(routes.blogCategoryPage.generate({ id: "phones", page: 2 })).toBe("/blog/category/phones/page/2");
        expect(routes.blogTag.generate({ id: "iphone" })).toBe("/blog/tag/iphone");
        expect(routes.blogTagPage.generate({ id: "iphone", page: 3 })).toBe("/blog/tag/iphone/page/3");
        expect(routes.blogCategory.directory).toBe("/blog/category/[id]");
        expect(routes.blogTagPage.directory).toBe("/blog/tag/[id]/page/[page]");
    });

    it("matches an archive path to its archive, never a post", () => {
        const all = flattenRoutes(routes);
        expect(findRoute(all, "/blog/category/phones")?.route.template).toBe("/blog/category/:id");
        expect(findRoute(all, "/blog/category/phones/page/2")?.route.template).toBe("/blog/category/:id/page/:page");
        expect(findRoute(all, "/blog/tag/iphone")?.route.template).toBe("/blog/tag/:id");
        expect(findRoute(all, "/blog/tag/iphone/page/3")?.route.template).toBe("/blog/tag/:id/page/:page");
    });

    it("declares a sales invoice's payable link", () => {
        const token = "Ab3_x-9KqLmN0pRsTuVwYz";
        expect(routes.invoice.generate({ token })).toBe(`/i/${token}`);
        expect(findRoute(flattenRoutes(routes), `/i/${token}`)?.route.template).toBe("/i/:token");
    });
});
