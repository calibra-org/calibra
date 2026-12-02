import type { HttpContext } from "@adonisjs/core/http";
import { manifestFor } from "@raayti/composer/registry";
import vine from "@vinejs/vine";
import type { FieldContext } from "@vinejs/vine/types";

import StorefrontDesign from "#models/storefront_design";
import StorefrontDesignVersion from "#models/storefront_design_version";
import User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { composableTemplate } from "#services/composer/design_service";
import { HANDOFF_PAGES, mintHandoff } from "#services/composer/handoff_service";
import { personName } from "#services/composer/lock_service";
import { deletedAdminsById } from "#services/deleted_admins";
import { findEditablePage } from "#services/pages/page_service";
import { shopUrlFor } from "#services/platform/shop_url";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";

/** A fixed page (`home`, `product`, `listing`) or a content page (`page:<id>`). */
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
     * `GET /api/v1/admin/composer/status` — what is live: version, when, by whom; unpublished changes
     * and when the draft was last edited (`draft_updated_at`, `null` before the first edit).
     */
    async status() {
        const tenant = await resolveTenantByRef(String(currentTenantId()));
        const template = tenant?.templateKey ?? "default";
        if (!manifestFor(template)) {
            return {
                data: {
                    template,
                    composable: false,
                    published: null,
                    has_unpublished_changes: false,
                    draft_updated_at: null,
                },
            };
        }
        const tenantId = String(currentTenantId());
        const design = await StorefrontDesign.query().where("template_key", template).where("tenant_id", tenantId).first();
        const version =
            design?.publishedVersionId != null
                ? await StorefrontDesignVersion.query()
                      .where("id", String(design.publishedVersionId))
                      .where("tenant_id", tenantId)
                      .first()
                : null;
        const publisher =
            version?.publishedBy != null
                ? ((await User.find(version.publishedBy)) ??
                  (await deletedAdminsById([version.publishedBy])).get(Number(version.publishedBy)) ??
                  null)
                : null;
        return {
            data: {
                template,
                composable: true,
                published: version
                    ? {
                          id: Number(version.id),
                          number: version.number,
                          published_at: version.createdAt.toISO()!,
                          published_by: publisher ? { id: Number(publisher.id), name: personName(publisher) } : null,
                      }
                    : null,
                has_unpublished_changes: design ? (version ? version.documentHash !== design.draftHash : true) : false,
                draft_updated_at: design?.draftUpdatedAt?.toISO() ?? null,
            },
        };
    }
}
