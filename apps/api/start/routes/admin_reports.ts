import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const AdminReportsController = () => import("#controllers/admin/reports_controller");
const AudienceReportController = () => import("#controllers/admin/audience_report_controller");
const RecommendationsReportController = () => import("#controllers/admin/recommendations_report_controller");

router
    .group(() => {
        router.get("/dashboard", [AdminReportsController, "dashboard"]).as("admin.reports.dashboard");
        router.get("/top-products", [AdminReportsController, "topProducts"]).as("admin.reports.top_products");
        router.get("/top-categories", [AdminReportsController, "topCategories"]).as("admin.reports.top_categories");
        router.get("/sales-stats", [AdminReportsController, "salesStats"]).as("admin.reports.sales_stats");
        router.get("/coupons-stats", [AdminReportsController, "couponsStats"]).as("admin.reports.coupons_stats");
        router.get("/revenue", [AdminReportsController, "revenueTable"]).as("admin.reports.revenue");
        router.get("/orders", [AdminReportsController, "ordersTable"]).as("admin.reports.orders");
        router.get("/products", [AdminReportsController, "productsTable"]).as("admin.reports.products");
        router.get("/categories", [AdminReportsController, "categoriesTable"]).as("admin.reports.categories");
        router.get("/coupons", [AdminReportsController, "couponsTable"]).as("admin.reports.coupons");
        router.get("/taxes", [AdminReportsController, "taxesTable"]).as("admin.reports.taxes");
        router.get("/stock", [AdminReportsController, "stockReport"]).as("admin.reports.stock");
        router.get("/audience", [AudienceReportController, "overview"]).as("admin.reports.audience");
        router.get("/audience/sources", [AudienceReportController, "sources"]).as("admin.reports.audience.sources");
        router.get("/audience/pages", [AudienceReportController, "pages"]).as("admin.reports.audience.pages");
        router.get("/audience/vitals", [AudienceReportController, "vitals"]).as("admin.reports.audience.vitals");
        router.get("/recommendations", [RecommendationsReportController, "show"]).as("admin.reports.recommendations");
        router
            .get("/recommendations/widgets", [RecommendationsReportController, "widgets"])
            .as("admin.reports.recommendations.widgets");
        router
            .get("/recommendations/products", [RecommendationsReportController, "products"])
            .as("admin.reports.recommendations.products");
        router
            .get("/recommendations/search-terms", [RecommendationsReportController, "searchTerms"])
            .as("admin.reports.recommendations.search_terms");
    })
    .prefix("/api/v1/admin/reports")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
