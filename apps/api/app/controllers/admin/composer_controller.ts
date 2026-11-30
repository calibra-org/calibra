import type { HttpContext } from "@adonisjs/core/http";
import { manifestFor } from "@calibra/composer/registry";
import vine from "@vinejs/vine";

import { designStorefront } from "#abilities/main";
import StorefrontDesign from "#models/storefront_design";
import StorefrontDesignVersion from "#models/storefront_design_version";
import User from "#models/user";
import { recordAudit } from "#services/admin_audit_log_service";
import { composableTemplate } from "#services/composer/design_service";
import { HANDOFF_PAGES, mintHandoff } from "#services/composer/handoff_service";
import { personName } from "#services/composer/lock_service";
import { shopUrlFor } from "#services/platform/shop_url";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";

const handoffValidator = vine.compile(vine.object({ page: vine.enum(HANDOFF_PAGES).optional() }));

/**
 * The admin side of the Composer: the "Customize shop" entry and the design status card. The admin
 * panel's launch route handler calls `handoff` server-side with the admin bearer token and sends the
 * browser to the returned `start_url`; the admin token itself never reaches the shop.
 */
export default class AdminComposerController {
    /**
     * `POST /api/v1/admin/composer/handoff` — mint a one-time, 60-second, tenant-bound handoff token
     * (needs `design_storefront`) and return the shop URL that exchanges it.
     */
    async handoff(ctx: HttpContext) {
        await ctx.bouncer.authorize(designStorefront);
        const { page = "home" } = await ctx.request.validateUsing(handoffValidator);
        await composableTemplate(ctx);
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

    /** `GET /api/v1/admin/composer/status` — what is live: version, when, by whom; unpublished changes. */
    async status(ctx: HttpContext) {
        const tenant = await resolveTenantByRef(String(currentTenantId()));
        const canDesign = await ctx.bouncer.allows(designStorefront);
        const template = tenant?.templateKey ?? "default";
        if (!manifestFor(template)) {
            return {
                data: { template, composable: false, can_design: canDesign, published: null, has_unpublished_changes: false },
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
        const publisher = version?.publishedBy != null ? await User.find(version.publishedBy) : null;
        return {
            data: {
                template,
                composable: true,
                can_design: canDesign,
                published: version
                    ? {
                          id: Number(version.id),
                          number: version.number,
                          published_at: version.createdAt.toISO()!,
                          published_by: publisher ? { id: Number(publisher.id), name: personName(publisher) } : null,
                      }
                    : null,
                has_unpublished_changes: design ? (version ? version.documentHash !== design.draftHash : true) : false,
            },
        };
    }
}
