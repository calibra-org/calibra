import { BaseSeeder } from "@adonisjs/lucid/seeders";
import { DateTime } from "luxon";

import {
    DEFAULT_CATEGORIES,
    DEFAULT_MACROS,
    DEFAULT_SNIPPETS,
    DEFAULT_TEAMS,
    FEEDBACK_CATEGORY_KEY,
} from "#services/support/defaults";
import { IRANIAN_HOLIDAYS_1405_1406 } from "#services/support/iranian_holidays";
import { DEFAULT_BUSINESS_CALENDAR } from "#services/support/sla_calendar";
import { defaultSlaMatrix } from "#services/support/sla_policy";

/** Bump when a new starter set is added below (each set runs once per database). */
const STARTER_SEED_VERSION = 2;

/** The last Solar Hijri year whose holidays {@link IRANIAN_HOLIDAYS_1405_1406} carries. */
const HOLIDAYS_THROUGH = 1406;

/**
 * SYSTEM seed — Raayti Support's control-plane defaults (`docs/support.md` §4, owner decisions
 * §7): the business calendar (Sat–Wed 9–18, Thu 9–13, Fri off, Tehran), the 1405–1406 holiday
 * table, the SLA matrix (plan tier × priority), the teams, the topics and the starter help snippets
 * and macros. Every row is console-editable, so this seed is insert-once: the calendar row
 * (`support_business_calendar`, id 1) remembers which sets have run (`starter_seed_version`,
 * `holidays_seeded_through`), so a re-seed on deploy never overwrites an edit and never re-adds a row
 * an operator deleted. Global tables (no RLS). Never creates operators or tenant data.
 */
export default class SupportSeeder extends BaseSeeder {
    async run() {
        const now = DateTime.utc().toSQL()!;

        await this.client
            .table("support_business_calendar")
            .insert({
                id: 1,
                timezone: DEFAULT_BUSINESS_CALENDAR.timezone,
                utc_offset_minutes: DEFAULT_BUSINESS_CALENDAR.utcOffsetMinutes,
                weekly: JSON.stringify(DEFAULT_BUSINESS_CALENDAR.weekly),
                half_day_end: DEFAULT_BUSINESS_CALENDAR.halfDayEnd,
                created_at: now,
                updated_at: now,
            })
            .onConflict("id")
            .ignore();

        const state = (await this.client.from("support_business_calendar").where("id", 1).forUpdate().first()) as {
            starter_seed_version: number;
            holidays_seeded_through: number;
        };

        if (state.starter_seed_version < STARTER_SEED_VERSION) {
            if (state.starter_seed_version < 1) await this.seedStarterCatalog(now);
            if (state.starter_seed_version < 2) await this.seedFeedbackTopic(now);
            await this.client
                .from("support_business_calendar")
                .where("id", 1)
                .update({ starter_seed_version: STARTER_SEED_VERSION });
        }

        if (state.holidays_seeded_through < HOLIDAYS_THROUGH) {
            const rows = IRANIAN_HOLIDAYS_1405_1406.map((holiday) => ({
                date: holiday.date,
                title: holiday.title,
                kind: holiday.kind,
                half_day: false,
                created_at: now,
                updated_at: now,
            }));
            await this.client.table("support_holidays").insert(rows).onConflict(["date", "title"]).ignore();
            await this.client
                .from("support_business_calendar")
                .where("id", 1)
                .update({ holidays_seeded_through: HOLIDAYS_THROUGH });
        }
    }

    /**
     * Starter set 2: the «نظر و بازخورد» topic the start page's feedback choice files into. A database
     * that ran set 1 before it existed gets it after the operator's topics; a fresh one already has it
     * from set 1 (in its place before «سایر»), so the insert is ignored.
     */
    private async seedFeedbackTopic(now: string) {
        const topic = DEFAULT_CATEGORIES.find((category) => category.key === FEEDBACK_CATEGORY_KEY)!;
        const last = (await this.client.from("support_categories").max("position as max").first()) as { max: number | null };
        await this.client
            .table("support_categories")
            .insert({
                key: topic.key,
                name: JSON.stringify(topic.name),
                icon: topic.icon,
                keywords: topic.keywords,
                route_prefixes: topic.routePrefixes,
                fields: JSON.stringify(topic.fields),
                default_team: topic.defaultTeam,
                default_priority: topic.defaultPriority,
                position: (last?.max ?? -1) + 1,
                created_at: now,
                updated_at: now,
            })
            .onConflict("key")
            .ignore();
    }

    /** Teams, topics, the SLA matrix, snippets and macros (starter set 1). */
    private async seedStarterCatalog(now: string) {
        await this.client
            .table("support_teams")
            .insert(
                DEFAULT_TEAMS.map((team, position) => ({
                    key: team.key,
                    name: JSON.stringify(team.name),
                    position,
                    created_at: now,
                    updated_at: now,
                })),
            )
            .onConflict("key")
            .ignore();

        await this.client
            .table("support_categories")
            .insert(
                DEFAULT_CATEGORIES.map((category, position) => ({
                    key: category.key,
                    name: JSON.stringify(category.name),
                    icon: category.icon,
                    keywords: category.keywords,
                    route_prefixes: category.routePrefixes,
                    fields: JSON.stringify(category.fields),
                    default_team: category.defaultTeam,
                    default_priority: category.defaultPriority,
                    position,
                    created_at: now,
                    updated_at: now,
                })),
            )
            .onConflict("key")
            .ignore();

        await this.client
            .table("support_sla_policies")
            .insert(
                defaultSlaMatrix().map((policy) => ({
                    plan_tier: policy.planTier,
                    priority: policy.priority,
                    first_response_min: policy.firstResponseMin,
                    next_response_min: policy.nextResponseMin,
                    resolution_min: policy.resolutionMin,
                    clock: policy.clock,
                    created_at: now,
                    updated_at: now,
                })),
            )
            .onConflict(["plan_tier", "priority"])
            .ignore();

        await this.client
            .table("support_help_snippets")
            .insert(
                DEFAULT_SNIPPETS.map((snippet, position) => ({
                    key: snippet.key,
                    category_key: snippet.categoryKey,
                    title: snippet.title,
                    body: snippet.body,
                    keywords: snippet.keywords,
                    route_prefix: snippet.routePrefix,
                    position,
                    created_at: now,
                    updated_at: now,
                })),
            )
            .onConflict("key")
            .ignore();

        await this.client
            .table("support_macros")
            .insert(
                DEFAULT_MACROS.map((macro, position) => ({
                    key: macro.key,
                    category_key: macro.categoryKey,
                    title: macro.title,
                    body: macro.body,
                    actions: JSON.stringify(macro.actions),
                    position,
                    created_at: now,
                    updated_at: now,
                })),
            )
            .onConflict("key")
            .ignore();
    }
}
