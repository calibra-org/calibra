import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { salesInvoicePdfDashboardLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminOrdersController = () => import("#controllers/admin/orders_controller");
const AdminOrderEditController = () => import("#controllers/admin/order_edit_controller");
const AdminOrderPdfController = () => import("#controllers/admin/order_pdf_controller");
const AdminOrderExportsController = () => import("#controllers/admin/order_exports_controller");

router
    .group(() => {
        router.get("/", [AdminOrdersController, "index"]).as("admin.orders.index");
        router.get("/counts", [AdminOrdersController, "counts"]).as("admin.orders.counts");
        router.post("/", [AdminOrdersController, "store"]).as("admin.orders.store");
        router.post("/batch", [AdminOrdersController, "batch"]).as("admin.orders.batch");
        /** Registered before `/:id` so the static segments win. */
        router.get("/export", [AdminOrderExportsController, "csv"]).as("admin.orders.export");
        router.post("/exports", [AdminOrderExportsController, "start"]).as("admin.orders.exports.start");
        router.get("/exports/:id", [AdminOrderExportsController, "show"]).as("admin.orders.exports.show");
        router.get("/exports/:id/download", [AdminOrderExportsController, "download"]).as("admin.orders.exports.download");
        router.get("/pdf", [AdminOrderPdfController, "show"]).as("admin.orders.pdf").use(salesInvoicePdfDashboardLimiter);
        router.get("/:id", [AdminOrdersController, "show"]).as("admin.orders.show");
        router.patch("/:id", [AdminOrdersController, "update"]).as("admin.orders.update");
        router.put("/:id", [AdminOrdersController, "update"]).as("admin.orders.put");
        router.delete("/:id", [AdminOrdersController, "destroy"]).as("admin.orders.destroy");
        router.post("/:id/status", [AdminOrdersController, "transitionStatus"]).as("admin.orders.status");
        router.post("/:id/mark-paid", [AdminOrdersController, "markPaid"]).as("admin.orders.markPaid");
        router.post("/:id/mark-shipped", [AdminOrdersController, "markShipped"]).as("admin.orders.markShipped");
        router
            .post("/:id/resend-confirmation", [AdminOrdersController, "resendConfirmation"])
            .as("admin.orders.resendConfirmation");

        /** Order editor surface — addresses, line items, fees, shipping, coupons, header, recalc, meta, stats. */
        router.patch("/:id/addresses/:kind", [AdminOrderEditController, "updateAddress"]).as("admin.orders.address.update");
        router.post("/:id/line-items", [AdminOrderEditController, "createLineItem"]).as("admin.orders.lineItems.create");
        router.patch("/:id/line-items/:lineId", [AdminOrderEditController, "updateLineItem"]).as("admin.orders.lineItems.update");
        router
            .delete("/:id/line-items/:lineId", [AdminOrderEditController, "deleteLineItem"])
            .as("admin.orders.lineItems.delete");
        router.post("/:id/fee-lines", [AdminOrderEditController, "createFee"]).as("admin.orders.fees.create");
        router.delete("/:id/fee-lines/:feeId", [AdminOrderEditController, "deleteFee"]).as("admin.orders.fees.delete");
        router
            .post("/:id/shipping-lines", [AdminOrderEditController, "createShippingLine"])
            .as("admin.orders.shippingLines.create");
        router
            .patch("/:id/shipping-lines/:lineId", [AdminOrderEditController, "updateShippingLine"])
            .as("admin.orders.shippingLines.update");
        router
            .delete("/:id/shipping-lines/:lineId", [AdminOrderEditController, "deleteShippingLine"])
            .as("admin.orders.shippingLines.delete");
        router.post("/:id/coupons", [AdminOrderEditController, "applyCoupon"]).as("admin.orders.coupons.apply");
        router.delete("/:id/coupons/:code", [AdminOrderEditController, "removeCoupon"]).as("admin.orders.coupons.remove");
        router.post("/:id/recalculate-totals", [AdminOrderEditController, "recalculateTotals"]).as("admin.orders.recalculate");
        router.patch("/:id/header", [AdminOrderEditController, "updateHeader"]).as("admin.orders.header.update");
        router.patch("/:id/meta", [AdminOrderEditController, "upsertMeta"]).as("admin.orders.meta.upsert");
        router.delete("/:id/meta/:key", [AdminOrderEditController, "deleteMeta"]).as("admin.orders.meta.delete");
        router.get("/:id/customer-stats", [AdminOrderEditController, "customerStats"]).as("admin.orders.customerStats");
    })
    .prefix("/api/v1/admin/orders")
    .use([...staffGate({ can: "orders.manage" }), middleware.sampleOrderGuard()]);
