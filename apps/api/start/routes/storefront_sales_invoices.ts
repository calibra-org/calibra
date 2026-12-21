import router from "@adonisjs/core/services/router";

import {
    salesInvoiceAddressLimiter,
    salesInvoicePayIpLimiter,
    salesInvoicePayLimiter,
    salesInvoicePdfIpLimiter,
    salesInvoicePdfLimiter,
    salesInvoicePublicLimiter,
    salesInvoiceViewLimiter,
} from "#start/limiter";

const SalesInvoicesController = () => import("#controllers/storefront/sales_invoices_controller");

/**
 * A sales invoice through its payable link (`docs/invoices.md` §5.2). Only the shop's web server calls
 * these: Caddy answers 404 for the path on the public API host. The token's shape is checked in the
 * service, before SQL, so a malformed one is the same 404 (and the same limiter cost) as an unknown one.
 */
router
    .group(() => {
        router.get("/", [SalesInvoicesController, "show"]).as("storefront.sales_invoices.show").use(salesInvoicePublicLimiter);
        router.post("/view", [SalesInvoicesController, "view"]).as("storefront.sales_invoices.view").use(salesInvoiceViewLimiter);
        router
            .post("/address", [SalesInvoicesController, "address"])
            .as("storefront.sales_invoices.address")
            .use(salesInvoiceAddressLimiter);
        router
            .post("/pay", [SalesInvoicesController, "pay"])
            .as("storefront.sales_invoices.pay")
            .use([salesInvoicePayIpLimiter, salesInvoicePayLimiter]);
        router
            .get("/pdf", [SalesInvoicesController, "pdf"])
            .as("storefront.sales_invoices.pdf")
            .use([salesInvoicePdfIpLimiter, salesInvoicePdfLimiter]);
    })
    .prefix("/api/v1/storefront/sales-invoices/:token");
