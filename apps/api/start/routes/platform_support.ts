import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const TicketsController = () => import("#controllers/platform/support_tickets_controller");
const SettingsController = () => import("#controllers/platform/support_settings_controller");
const IncidentsController = () => import("#controllers/platform/support_incidents_controller");

/** A numeric path id. */
const ID = /^[1-9]\d{0,17}$/;

/**
 * Raayti Support, the console side (`docs/support.md` §3): the inbox and ticket page, bulk actions,
 * take-next / away, presence, attachments, macros and saved views (any operator; shared ones are
 * owner-only in the service), incidents, feature requests, reports, and the owner-only catalog
 * (`platformRole("owner")` on writes: topics, teams, SLA matrix, calendar, holidays, snippets).
 * Platform routes are not `/api/v1/admin`, so none of them is an MCP surface. Literal routes come
 * before `/:id`.
 */
router
    .group(() => {
        router.get("/tickets", [TicketsController, "index"]).as("platform.support.tickets.index");
        router.get("/tickets/counts", [TicketsController, "counts"]).as("platform.support.tickets.counts");
        router.post("/tickets/bulk", [TicketsController, "bulk"]).as("platform.support.tickets.bulk");
        router.get("/tickets/:id", [TicketsController, "show"]).where("id", ID).as("platform.support.tickets.show");
        router.patch("/tickets/:id", [TicketsController, "update"]).where("id", ID).as("platform.support.tickets.update");
        router.get("/tickets/:id/context", [TicketsController, "context"]).where("id", ID).as("platform.support.tickets.context");
        router.post("/tickets/:id/messages", [TicketsController, "reply"]).where("id", ID).as("platform.support.tickets.reply");
        router
            .post("/tickets/:id/presence", [TicketsController, "presence"])
            .where("id", ID)
            .as("platform.support.tickets.presence");
        router
            .post("/tickets/:id/impersonate", [TicketsController, "impersonate"])
            .where("id", ID)
            .as("platform.support.tickets.impersonate");
        router.post("/tickets/:id/merge", [TicketsController, "merge"]).where("id", ID).as("platform.support.tickets.merge");
        router
            .post("/tickets/:id/macro-preview", [TicketsController, "macroPreview"])
            .where("id", ID)
            .as("platform.support.tickets.macro_preview");
        router.post("/take-next", [TicketsController, "takeNext"]).as("platform.support.take_next");
        router.get("/operators", [TicketsController, "operators"]).as("platform.support.operators");
        router.post("/availability", [TicketsController, "availability"]).as("platform.support.availability");
        router.post("/seen", [TicketsController, "seen"]).as("platform.support.seen");
        router.post("/attachments", [TicketsController, "upload"]).as("platform.support.attachments.upload");
        router
            .get("/attachments/:attId", [TicketsController, "download"])
            .where("attId", ID)
            .as("platform.support.attachments.download");

        router.get("/macros", [SettingsController, "macros"]).as("platform.support.macros.index");
        router.post("/macros", [SettingsController, "storeMacro"]).as("platform.support.macros.store");
        router.patch("/macros/:id", [SettingsController, "updateMacro"]).where("id", ID).as("platform.support.macros.update");
        router.delete("/macros/:id", [SettingsController, "destroyMacro"]).where("id", ID).as("platform.support.macros.destroy");
        router.get("/views", [SettingsController, "views"]).as("platform.support.views.index");
        router.post("/views", [SettingsController, "storeView"]).as("platform.support.views.store");
        router.patch("/views/:id", [SettingsController, "updateView"]).where("id", ID).as("platform.support.views.update");
        router.delete("/views/:id", [SettingsController, "destroyView"]).where("id", ID).as("platform.support.views.destroy");

        router.get("/incidents", [IncidentsController, "incidents"]).as("platform.support.incidents.index");
        router.post("/incidents", [IncidentsController, "storeIncident"]).as("platform.support.incidents.store");
        router.get("/incidents/:id", [IncidentsController, "showIncident"]).where("id", ID).as("platform.support.incidents.show");
        router
            .patch("/incidents/:id", [IncidentsController, "updateIncident"])
            .where("id", ID)
            .as("platform.support.incidents.update");
        router
            .delete("/incidents/:id", [IncidentsController, "destroyIncident"])
            .where("id", ID)
            .as("platform.support.incidents.destroy");
        router
            .post("/incidents/:id/updates", [IncidentsController, "postUpdate"])
            .where("id", ID)
            .as("platform.support.incidents.post_update");
        router.get("/feature-requests", [IncidentsController, "features"]).as("platform.support.features.index");
        router.post("/feature-requests", [IncidentsController, "storeFeature"]).as("platform.support.features.store");
        router
            .patch("/feature-requests/:id", [IncidentsController, "updateFeature"])
            .where("id", ID)
            .as("platform.support.features.update");
        router
            .delete("/feature-requests/:id", [IncidentsController, "destroyFeature"])
            .where("id", ID)
            .as("platform.support.features.destroy");
        router.get("/reports", [IncidentsController, "reports"]).as("platform.support.reports");

        router.get("/categories", [SettingsController, "categories"]).as("platform.support.categories.index");
        router.get("/teams", [SettingsController, "teams"]).as("platform.support.teams.index");
        router.get("/sla-policies", [SettingsController, "slaPolicies"]).as("platform.support.sla_policies.index");
        router.get("/calendar", [SettingsController, "calendar"]).as("platform.support.calendar.show");
        router.get("/holidays", [SettingsController, "holidays"]).as("platform.support.holidays.index");
        router.get("/snippets", [SettingsController, "snippets"]).as("platform.support.snippets.index");

        router
            .group(() => {
                router.post("/categories", [SettingsController, "storeCategory"]).as("platform.support.categories.store");
                router
                    .post("/categories/reorder", [SettingsController, "reorderCategories"])
                    .as("platform.support.categories.reorder");
                router
                    .patch("/categories/:id", [SettingsController, "updateCategory"])
                    .where("id", ID)
                    .as("platform.support.categories.update");
                router
                    .delete("/categories/:id", [SettingsController, "destroyCategory"])
                    .where("id", ID)
                    .as("platform.support.categories.destroy");
                router.post("/teams", [SettingsController, "storeTeam"]).as("platform.support.teams.store");
                router
                    .patch("/teams/:id", [SettingsController, "updateTeam"])
                    .where("id", ID)
                    .as("platform.support.teams.update");
                router
                    .delete("/teams/:id", [SettingsController, "destroyTeam"])
                    .where("id", ID)
                    .as("platform.support.teams.destroy");
                router.post("/sla-policies", [SettingsController, "storeSlaPolicy"]).as("platform.support.sla_policies.store");
                router
                    .patch("/sla-policies/:id", [SettingsController, "updateSlaPolicy"])
                    .where("id", ID)
                    .as("platform.support.sla_policies.update");
                router
                    .delete("/sla-policies/:id", [SettingsController, "destroySlaPolicy"])
                    .where("id", ID)
                    .as("platform.support.sla_policies.destroy");
                router.put("/calendar", [SettingsController, "updateCalendar"]).as("platform.support.calendar.update");
                router.post("/holidays", [SettingsController, "storeHoliday"]).as("platform.support.holidays.store");
                router
                    .patch("/holidays/:id", [SettingsController, "updateHoliday"])
                    .where("id", ID)
                    .as("platform.support.holidays.update");
                router
                    .delete("/holidays/:id", [SettingsController, "destroyHoliday"])
                    .where("id", ID)
                    .as("platform.support.holidays.destroy");
                router.post("/snippets", [SettingsController, "storeSnippet"]).as("platform.support.snippets.store");
                router
                    .patch("/snippets/:id", [SettingsController, "updateSnippet"])
                    .where("id", ID)
                    .as("platform.support.snippets.update");
                router
                    .delete("/snippets/:id", [SettingsController, "destroySnippet"])
                    .where("id", ID)
                    .as("platform.support.snippets.destroy");
            })
            .use(middleware.platformRole("owner"));
    })
    .prefix("/api/v1/platform/support")
    .use(middleware.platformAuth());
