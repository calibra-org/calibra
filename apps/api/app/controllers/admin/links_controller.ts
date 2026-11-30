import type { HttpContext } from "@adonisjs/core/http";
import { MAX_RESOLVE_REFS } from "@calibra/links";
import vine from "@vinejs/vine";

import { kindContext, parseKinds, resolveLinks, searchLinks } from "#services/links/link_service";

const searchValidator = vine.compile(
    vine.object({
        q: vine.string().trim().maxLength(100).optional(),
        kinds: vine.string().trim().maxLength(200).optional(),
        parent: vine.number().withoutDecimals().positive().optional(),
        limit: vine.number().withoutDecimals().range([1, 60]).optional(),
    }),
);

const resolveValidator = vine.compile(
    vine.object({
        refs: vine
            .string()
            .trim()
            .maxLength(MAX_RESOLVE_REFS * 32)
            .regex(/^[a-z_]+:\d{1,18}(,[a-z_]+:\d{1,18})*$/)
            .optional(),
        path: vine.array(vine.string().trim().maxLength(2048)).maxLength(10).optional(),
    }),
);

/** The query parser splits `a,b` into a list; both spellings mean the same comma list. */
function commaList(value: unknown): unknown {
    return Array.isArray(value) ? value.join(",") : value;
}

/** A repeated parameter (`path=a&path=b`) as a list. */
function list(value: unknown): unknown {
    if (value === undefined) return undefined;
    return Array.isArray(value) ? value : [value];
}

/**
 * The link picker's API, shared by the admin (`/api/v1/admin/links/*`) and the Composer editor
 * (`/api/v1/composer/links/*`, through the shop's editor BFF): one ranked search across every kind
 * of thing a link can open, and a batch resolve that turns stored links into chip data. Read-only
 * and tenant-scoped.
 */
export default class LinksController {
    /** `GET …/links/search?q=&kinds=&parent=&limit=` */
    async search(ctx: HttpContext) {
        const qs = ctx.request.qs();
        const input = await ctx.request.validateUsing(searchValidator, { data: { ...qs, kinds: commaList(qs.kinds) } });
        const context = await kindContext(ctx.i18n.locale);
        const result = await searchLinks(context, {
            q: input.q ?? "",
            kinds: parseKinds(input.kinds),
            parent: input.parent ?? null,
            limit: input.limit ?? 30,
        });
        return { data: result };
    }

    /** `GET …/links/resolve?refs=category:12,product:7&path=/category/phones` */
    async resolve(ctx: HttpContext) {
        const qs = ctx.request.qs();
        const input = await ctx.request.validateUsing(resolveValidator, {
            data: { refs: commaList(qs.refs), path: list(qs.path) },
        });
        const refs = (input.refs ?? "").split(",").filter(Boolean).slice(0, MAX_RESOLVE_REFS);
        const context = await kindContext(ctx.i18n.locale);
        return { data: await resolveLinks(context, refs, input.path ?? [], []) };
    }
}
