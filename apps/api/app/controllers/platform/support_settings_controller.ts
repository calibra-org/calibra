import type { HttpContext } from "@adonisjs/core/http";

import { PlatformError } from "#exceptions/platform_error";
import * as settings from "#services/support/console_settings";
import { pathId } from "#services/support/operator_context";
import type { BusinessCalendar } from "#services/support/sla_calendar";
import {
    calendarValidator,
    categoryValidator,
    holidayListValidator,
    holidayValidator,
    macroListValidator,
    macroValidator,
    reorderValidator,
    slaPolicyValidator,
    snippetListValidator,
    snippetValidator,
    teamValidator,
    viewValidator,
} from "#validators/platform/support_validator";

function required<T>(value: T | undefined, field: string): T {
    if (value === undefined || value === null || value === "")
        throw new PlatformError(422, "E_VALIDATION_ERROR", "Required", { field, rule: "required" });
    return value;
}

/**
 * Console → Support settings (`docs/support.md` §3, §5): macros and saved views (personal for anyone,
 * shared for the console owner, checked in the service) and the owner-only catalog behind
 * `platformRole("owner")` on its writes: topics (drag order), teams and members, the SLA matrix, the
 * business calendar, holidays and help snippets. Every write answers `changed` (a same-value PATCH
 * writes nothing).
 */
export default class PlatformSupportSettingsController {
    async macros(ctx: HttpContext) {
        const q = await macroListValidator.validate(ctx.request.qs());
        return { data: await settings.listMacros(ctx, { q: q.q, category: q.category, includeInactive: q.include_inactive }) };
    }

    async storeMacro(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(macroValidator);
        ctx.response.status(201);
        return {
            data: await settings.createMacro(ctx, {
                title: required(body.title, "title"),
                body: required(body.body, "body"),
                categoryKey: body.category_key,
                shared: body.shared,
                actions: body.actions,
                position: body.position,
                active: body.active,
            }),
        };
    }

    async updateMacro(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(macroValidator);
        return settings.updateMacro(ctx, pathId(ctx.params.id, "E_SUPPORT_MACRO_NOT_FOUND"), {
            title: body.title,
            body: body.body,
            categoryKey: body.category_key,
            actions: body.actions,
            position: body.position,
            active: body.active,
        });
    }

    async destroyMacro(ctx: HttpContext) {
        await settings.deleteMacro(ctx, pathId(ctx.params.id, "E_SUPPORT_MACRO_NOT_FOUND"));
        return ctx.response.noContent();
    }

    async views(ctx: HttpContext) {
        return { data: await settings.listViews(ctx) };
    }

    async storeView(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(viewValidator);
        ctx.response.status(201);
        return {
            data: await settings.createView(ctx, {
                name: required(body.name, "name"),
                filters: body.filters ?? {},
                shared: body.shared,
                position: body.position,
            }),
        };
    }

    async updateView(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(viewValidator);
        return settings.updateView(ctx, pathId(ctx.params.id, "E_SUPPORT_VIEW_NOT_FOUND"), {
            name: body.name,
            filters: body.filters,
            position: body.position,
        });
    }

    async destroyView(ctx: HttpContext) {
        await settings.deleteView(ctx, pathId(ctx.params.id, "E_SUPPORT_VIEW_NOT_FOUND"));
        return ctx.response.noContent();
    }

    async categories() {
        return { data: await settings.listCategories() };
    }

    async storeCategory(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(categoryValidator);
        ctx.response.status(201);
        return {
            data: await settings.createCategory(ctx, {
                key: required(body.key, "key"),
                name: required(body.name, "name"),
                icon: body.icon,
                keywords: body.keywords,
                routePrefixes: body.route_prefixes,
                fields: body.fields,
                defaultTeam: body.default_team,
                defaultPriority: body.default_priority,
                active: body.active,
            }),
        };
    }

    async updateCategory(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(categoryValidator);
        return settings.updateCategory(ctx, pathId(ctx.params.id, "E_SUPPORT_CATEGORY_NOT_FOUND"), {
            name: body.name,
            icon: body.icon,
            keywords: body.keywords,
            routePrefixes: body.route_prefixes,
            fields: body.fields,
            defaultTeam: body.default_team,
            defaultPriority: body.default_priority,
            active: body.active,
        });
    }

    async destroyCategory(ctx: HttpContext) {
        await settings.deleteCategory(ctx, pathId(ctx.params.id, "E_SUPPORT_CATEGORY_NOT_FOUND"));
        return ctx.response.noContent();
    }

    async reorderCategories(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(reorderValidator);
        const { changed } = await settings.reorderCategories(ctx, body.ids);
        return { data: await settings.listCategories(), changed };
    }

    async teams() {
        return { data: await settings.listTeams() };
    }

    async storeTeam(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(teamValidator);
        ctx.response.status(201);
        return {
            data: await settings.createTeam(ctx, {
                key: required(body.key, "key"),
                name: required(body.name, "name"),
                active: body.active,
                position: body.position,
                members: body.members,
            }),
        };
    }

    async updateTeam(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(teamValidator);
        return settings.updateTeam(ctx, pathId(ctx.params.id, "E_SUPPORT_TEAM_NOT_FOUND"), {
            name: body.name,
            active: body.active,
            position: body.position,
            members: body.members,
        });
    }

    async destroyTeam(ctx: HttpContext) {
        await settings.deleteTeam(ctx, pathId(ctx.params.id, "E_SUPPORT_TEAM_NOT_FOUND"));
        return ctx.response.noContent();
    }

    async slaPolicies() {
        return { data: await settings.listSlaPolicies() };
    }

    async storeSlaPolicy(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(slaPolicyValidator);
        ctx.response.status(201);
        return {
            data: await settings.createSlaPolicy(ctx, {
                planTier: required(body.plan_tier, "plan_tier"),
                priority: required(body.priority, "priority"),
                firstResponseMin: required(body.first_response_min, "first_response_min"),
                nextResponseMin: required(body.next_response_min, "next_response_min"),
                resolutionMin: required(body.resolution_min, "resolution_min"),
                clock: body.clock ?? "business",
            }),
        };
    }

    async updateSlaPolicy(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(slaPolicyValidator);
        return settings.updateSlaPolicy(ctx, pathId(ctx.params.id, "E_SUPPORT_SLA_POLICY_NOT_FOUND"), {
            firstResponseMin: body.first_response_min,
            nextResponseMin: body.next_response_min,
            resolutionMin: body.resolution_min,
            clock: body.clock,
        });
    }

    async destroySlaPolicy(ctx: HttpContext) {
        await settings.deleteSlaPolicy(ctx, pathId(ctx.params.id, "E_SUPPORT_SLA_POLICY_NOT_FOUND"));
        return ctx.response.noContent();
    }

    async calendar() {
        return { data: await settings.getCalendar() };
    }

    async updateCalendar(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(calendarValidator);
        return settings.updateCalendar(ctx, {
            weekly: body.weekly as Partial<BusinessCalendar["weekly"]> as BusinessCalendar["weekly"] | undefined,
            halfDayEnd: body.half_day_end,
        });
    }

    async holidays(ctx: HttpContext) {
        const q = await holidayListValidator.validate(ctx.request.qs());
        return { data: await settings.listHolidays(q) };
    }

    async storeHoliday(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(holidayValidator);
        ctx.response.status(201);
        return {
            data: await settings.createHoliday(ctx, {
                date: required(body.date, "date"),
                title: required(body.title, "title"),
                kind: body.kind,
                halfDay: body.half_day,
            }),
        };
    }

    async updateHoliday(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(holidayValidator);
        return settings.updateHoliday(ctx, pathId(ctx.params.id, "E_SUPPORT_HOLIDAY_NOT_FOUND"), {
            date: body.date,
            title: body.title,
            kind: body.kind,
            halfDay: body.half_day,
        });
    }

    async destroyHoliday(ctx: HttpContext) {
        await settings.deleteHoliday(ctx, pathId(ctx.params.id, "E_SUPPORT_HOLIDAY_NOT_FOUND"));
        return ctx.response.noContent();
    }

    async snippets(ctx: HttpContext) {
        const q = await snippetListValidator.validate(ctx.request.qs());
        return { data: await settings.listSnippets(q) };
    }

    async storeSnippet(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(snippetValidator);
        ctx.response.status(201);
        return {
            data: await settings.createSnippet(ctx, {
                title: required(body.title, "title"),
                body: required(body.body, "body"),
                categoryKey: body.category_key,
                keywords: body.keywords,
                routePrefix: body.route_prefix,
                position: body.position,
                active: body.active,
            }),
        };
    }

    async updateSnippet(ctx: HttpContext) {
        const body = await ctx.request.validateUsing(snippetValidator);
        return settings.updateSnippet(ctx, pathId(ctx.params.id, "E_SUPPORT_SNIPPET_NOT_FOUND"), {
            categoryKey: body.category_key,
            title: body.title,
            body: body.body,
            keywords: body.keywords,
            routePrefix: body.route_prefix,
            position: body.position,
            active: body.active,
        });
    }

    async destroySnippet(ctx: HttpContext) {
        await settings.deleteSnippet(ctx, pathId(ctx.params.id, "E_SUPPORT_SNIPPET_NOT_FOUND"));
        return ctx.response.noContent();
    }
}
