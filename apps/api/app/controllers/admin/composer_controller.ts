import type { HttpContext } from "@adonisjs/core/http";
import { normalizeDesign } from "@raayti/composer";
import type { DesignDocument } from "@raayti/composer";
import { manifestFor } from "@raayti/composer/registry";
import vine from "@vinejs/vine";
import type { FieldContext } from "@vinejs/vine/types";

import ComposerLock from "#models/composer_lock";
import StorefrontDesign from "#models/storefront_design";
import StorefrontDesignVersion from "#models/storefront_design_version";
import User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { composableTemplate } from "#services/composer/design_service";
import { HANDOFF_PAGES, mintHandoff } from "#services/composer/handoff_service";
import { isLive, personName } from "#services/composer/lock_service";
import { resolveRefs } from "#services/composer/ref_resolver";
import { themeFromBranding } from "#services/composer/theme_projection";
import { unpublishedDesign } from "#services/composer/unpublished_design";
import { deletedAdminsById } from "#services/deleted_admins";
import { ActorDirectory } from "#services/members/actor_directory";
import { findEditablePage } from "#services/pages/page_service";
import { shopUrlFor } from "#services/platform/shop_url";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";

/** How many published versions the status lists (the editor's Versions panel has them all). */
const RECENT_VERSIONS = 5;

/** Sections a page shows on at least one device (a section hidden on both is not on the page). */
function sectionCount(design: DesignDocument, page: string): number {
    const zones = design.pages[page]?.zones ?? {};
    return Object.values(zones)
        .flat()
        .filter((section) => !(section.hidden?.mobile && section.hidden?.desktop)).length;
}

type Person = Pick<User, "id" | "displayName" | "email">;

/** Live and deleted admins by id (a deleted owner keeps their name on what they did). */
async function peopleById(ids: Array<bigint | number | null | undefined>): Promise<Map<number, Person>> {
    const wanted = [...new Set(ids.filter((id) => id !== null && id !== undefined).map(Number))];
    const users = wanted.length ? await User.query().whereIn("id", wanted) : [];
    await ActorDirectory.attachUsers(users);
    const byId = new Map<number, Person>(users.map((user) => [Number(user.id), user]));
    const deleted = await deletedAdminsById(wanted.filter((id) => !byId.has(id)));
    for (const [id, user] of deleted) byId.set(id, user);
    return byId;
}

/** A fixed page (`home`, `product`, `listing`, `login`) or a content page (`page:<id>`). */
const PAGE_TARGET = /^page:([1-9]\d{0,17})$/;
const handoffPageRule = vine.createRule((value: unknown, _options: undefined, field: FieldContext) => {
    if (typeof value !== "string") return;
    if ((HANDOFF_PAGES as readonly string[]).includes(value) || PAGE_TARGET.test(value)) return;
    field.report("The selected {{ field }} is invalid", "enum", field);
});
const handoffValidator = vine.compile(
    vine.object({ page: vine.string().trim().maxLength(24).use(handoffPageRule()).optional() }),
);

/**
 * The admin side of the Composer: the "Customize shop" entry and the design status card. The admin
 * panel's launch route handler calls `handoff` server-side with the admin bearer token and sends the
 * browser to the returned `start_url`; the admin token itself never reaches the shop.
 */
export default class AdminComposerController {
    /**
     * `POST /api/v1/admin/composer/handoff` — mint a one-time, 60-second, tenant-bound handoff token
     * (any owner of the shop) and return the shop URL that exchanges it.
     */
    async handoff(ctx: HttpContext) {
        const { page = "home" } = await ctx.request.validateUsing(handoffValidator);
        await composableTemplate(ctx);
        const target = PAGE_TARGET.exec(page);
        /** A content page must be one of THIS shop's pages, not in the trash. */
        if (target) await findEditablePage(ctx, Number(target[1]));
        const tenant = await resolveTenantByRef(String(currentTenantId()));
        const user = ctx.auth.getUserOrFail();
        const { token, expiresAt } = await mintHandoff(Number(user.id), page);
        await recordAudit({
            ctx,
            actorUserId: Number(user.id),
            action: "composer.handoff.mint",
            entityKind: "storefront_design",
            entityId: null,
            payload: { page },
        });
        ctx.response.header("Cache-Control", "no-store");
        ctx.response.status(201);
        return {
            data: {
                start_url: `${shopUrlFor(tenant!.slug)}/__editor/start?t=${encodeURIComponent(token)}`,
                expires_at: expiresAt.toISO()!,
            },
        };
    }

    /**
     * `GET /api/v1/admin/composer/status` — the Shop design page's facts: what is live (version, when,
     * by whom), the draft (unpublished changes, when and by whom it was last edited, who holds the
     * edit lock right now), the last few published versions, and the shop's live look (name, tagline,
     * logo, brand colour, sections per fixed page). The admin cannot frame the shop (it answers
     * `frame-ancestors 'self'`), so it draws the shop from these facts instead.
     */
    async status(ctx: HttpContext) {
        const tenant = await resolveTenantByRef(String(currentTenantId()));
        const template = tenant?.templateKey ?? "default";
        const manifest = manifestFor(template);
        if (!manifest || !tenant) {
            return {
                data: {
                    template,
                    composable: false,
                    published: null,
                    has_unpublished_changes: false,
                    draft_updated_at: null,
                    draft_updated_by: null,
                    editing: null,
                    version_count: 0,
                    recent_versions: [],
                    look: null,
                    page_sections: null,
                },
            };
        }
        const tenantId = String(currentTenantId());
        const design = await StorefrontDesign.query().where("template_key", template).where("tenant_id", tenantId).first();
        const versions = () => StorefrontDesignVersion.query().where("template_key", template).where("tenant_id", tenantId);
        const recent = await versions().orderBy("number", "desc").limit(RECENT_VERSIONS);
        const counted = await versions().count("* as total").first();
        const currentId = design?.publishedVersionId == null ? null : Number(design.publishedVersionId);
        const version =
            currentId === null
                ? null
                : (recent.find((row) => Number(row.id) === currentId) ?? (await versions().where("id", currentId).first()));
        const lock = await ComposerLock.query().where("template_key", template).where("tenant_id", tenantId).first();
        const holder = lock && isLive(lock) ? lock : null;
        const people = await peopleById([
            ...recent.map((row) => row.publishedBy),
            version?.publishedBy,
            design?.draftUpdatedBy,
            holder?.userId,
        ]);
        const person = (id: bigint | number | null | undefined) => {
            const user = id === null || id === undefined ? undefined : people.get(Number(id));
            return user ? { id: Number(user.id), name: personName(user) } : null;
        };
        /**
         * The theme shoppers see: publishing projects it into the branding settings, and before the
         * first publish the shop renders from those settings too. The pages are the published
         * document's, else the template's default composition (what the shop renders unpublished).
         */
        const theme = await themeFromBranding(manifest, tenant.name);
        const live = version
            ? normalizeDesign(version.document, manifest)
            : (await unpublishedDesign(manifest, tenant.name)).document;
        const logoId = theme.identity.logo?.media_id;
        const logo = logoId
            ? (await resolveRefs({ media: [logoId], collections: [], categories: [] }, ctx.i18n.locale)).media[String(logoId)]
            : undefined;
        return {
            data: {
                template,
                composable: true,
                published: version
                    ? {
                          id: Number(version.id),
                          number: version.number,
                          published_at: version.createdAt.toISO()!,
                          published_by: person(version.publishedBy),
                      }
                    : null,
                has_unpublished_changes: design ? (version ? version.documentHash !== design.draftHash : true) : false,
                draft_updated_at: design?.draftUpdatedAt?.toISO() ?? null,
                draft_updated_by: design ? person(design.draftUpdatedBy) : null,
                editing: holder ? { by: person(holder.userId), since: holder.acquiredAt.toISO()! } : null,
                version_count: Number(counted?.$extras.total ?? 0),
                recent_versions: recent.map((row) => ({
                    id: Number(row.id),
                    number: row.number,
                    source: row.source as "publish" | "restore",
                    note: row.note,
                    published_at: row.createdAt.toISO()!,
                    published_by: person(row.publishedBy),
                    is_current: currentId !== null && Number(row.id) === currentId,
                })),
                look: {
                    name: theme.identity.name,
                    tagline: theme.identity.tagline,
                    brand_color: theme.brand_color,
                    logo_url: logo?.url ?? null,
                },
                page_sections: {
                    home: sectionCount(live, "home"),
                    product: sectionCount(live, "product"),
                    listing: sectionCount(live, "listing"),
                },
            },
        };
    }
}
