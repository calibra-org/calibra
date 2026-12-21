import router from "@adonisjs/core/services/router";

import { adminWriteLimiter, salesInvoicePdfIpLimiter, salesInvoicePdfLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const SalesInvoicesController = () => import("#controllers/admin/sales_invoices_controller");
const SalesInvoiceSettingsController = () => import("#controllers/admin/sales_invoice_settings_controller");

/** A document id in a path. */
const ID = /^[1-9]\d{0,17}$/;
/** A version number in a path. */
const VERSION = /^[1-9]\d{0,8}$/;

/**
 * Sales invoices and proformas «فاکتورها» (`docs/invoices.md` §5.1): every member who sells by phone
 * builds and keeps documents (`sales_invoices.manage`, staff and up). Over MCP an AI app lists and
 * reads them and writes drafts only; delete, duplicate and the phone lookup stay in the dashboard
 * (`#authz/mcp_policy`). Sending, renewing, the link, the PDF and cancelling are a person's (dashboard only);
 * payment routes come with their slice. Send and renew take from the hourly send budgets inside the
 * service, once the send is permitted (`#services/sales_invoices/sending_limits`). The literal routes come before `/:id`.
 */
router
    .group(() => {
        router.get("/sales-invoices", [SalesInvoicesController, "index"]).as("admin.sales_invoices.index");
        router.get("/sales-invoices/counts", [SalesInvoicesController, "counts"]).as("admin.sales_invoices.counts");
        router
            .get("/sales-invoices/customer-match", [SalesInvoicesController, "customerMatch"])
            .as("admin.sales_invoices.customer_match");
        router
            .post("/sales-invoices", [SalesInvoicesController, "store"])
            .as("admin.sales_invoices.store")
            .use(adminWriteLimiter);
        router.get("/sales-invoices/:id", [SalesInvoicesController, "show"]).as("admin.sales_invoices.show").where("id", ID);
        router
            .put("/sales-invoices/:id", [SalesInvoicesController, "update"])
            .as("admin.sales_invoices.update")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .delete("/sales-invoices/:id", [SalesInvoicesController, "destroy"])
            .as("admin.sales_invoices.destroy")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/sales-invoices/:id/duplicate", [SalesInvoicesController, "duplicate"])
            .as("admin.sales_invoices.duplicate")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .get("/sales-invoices/:id/events", [SalesInvoicesController, "events"])
            .as("admin.sales_invoices.events")
            .where("id", ID);
        router
            .get("/sales-invoices/:id/versions/:version", [SalesInvoicesController, "version"])
            .as("admin.sales_invoices.versions.show")
            .where("id", ID)
            .where("version", VERSION);
        router
            .post("/sales-invoices/:id/send", [SalesInvoicesController, "send"])
            .as("admin.sales_invoices.send")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/sales-invoices/:id/renew", [SalesInvoicesController, "renew"])
            .as("admin.sales_invoices.renew")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/sales-invoices/:id/rotate-link", [SalesInvoicesController, "rotateLink"])
            .as("admin.sales_invoices.rotate_link")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/sales-invoices/:id/cancel", [SalesInvoicesController, "cancel"])
            .as("admin.sales_invoices.cancel")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/sales-invoices/:id/check-payment", [SalesInvoicesController, "checkPayment"])
            .as("admin.sales_invoices.check_payment")
            .where("id", ID)
            .use(adminWriteLimiter);
        router.get("/sales-invoices/:id/link", [SalesInvoicesController, "link"]).as("admin.sales_invoices.link").where("id", ID);
        router
            .get("/sales-invoices/:id/pdf", [SalesInvoicesController, "pdf"])
            .as("admin.sales_invoices.pdf")
            .where("id", ID)
            .use([salesInvoicePdfIpLimiter, salesInvoicePdfLimiter]);
        router.get("/settings/sales-invoices", [SalesInvoiceSettingsController, "show"]).as("admin.settings.sales_invoices.show");
    })
    .prefix("/api/v1/admin")
    .use(staffGate({ can: "sales_invoices.manage" }));

/**
 * The invoice settings' writes «تنظیمات فاکتور» (§6.6): owners and admins only (`settings.manage`),
 * while every member who sells reads them above.
 */
router
    .patch("/api/v1/admin/settings/sales-invoices", [SalesInvoiceSettingsController, "update"])
    .as("admin.settings.sales_invoices.update")
    .use([...staffGate({ can: "settings.manage" }), adminWriteLimiter]);
