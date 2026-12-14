import {
    type EntityKind,
    type LinkEntities,
    type LinkKind,
    type LinkRef,
    type LinkTarget,
    type LinkValue,
    isLinkKind,
    LINK_KIND_KEYS,
    linkRef,
    parseLinkInput,
    parseRefKey,
    rankTargets,
    refKey,
    searchTokens,
} from "@raayti/links";

import {
    categoryChildren,
    categoryTrail,
    type KindContext,
    type ResolvedTarget,
    SERVER_LINK_KINDS,
    SUGGEST_LIMITS,
} from "#services/links/link_kinds";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Link search + resolve for the pickers (admin and the Composer editor) and the tenant checks /
 * render lookups the Composer needs. Everything runs in the request's tenant
 * context; see `link_kinds.ts` for the per-kind queries.
 */

/** The shop's template key (links resolve to that template's paths). */
export async function currentTemplate(): Promise<string> {
    const row = (await currentTrx().from("tenants").where("id", String(currentTenantId())).select("template_key").first()) as {
        template_key: string | null;
    } | null;
    return row?.template_key ?? "default";
}

export async function kindContext(locale: string, template?: string): Promise<KindContext> {
    return {
        trx: currentTrx(),
        tenantId: String(currentTenantId()),
        locale,
        template: template ?? (await currentTemplate()),
    };
}

export interface LinkSearchInput {
    q: string;
    kinds: LinkKind[] | null;
    parent: number | null;
    limit: number;
}

export interface LinkSearchOutput {
    mode: "search" | "suggest" | "browse";
    results: LinkTarget[];
    trail: LinkTarget[];
}

/**
 * Runs `fetch` for each kind one after another, in order: every kind queries through the request
 * transaction's single connection, which must not get a second query while one runs.
 */
async function eachKind<K, T>(kinds: readonly K[], fetch: (kind: K) => Promise<T>): Promise<T[]> {
    const out: T[] = [];
    for (const kind of kinds) out.push(await fetch(kind));
    return out;
}

/** Per-kind candidates fetched before ranking (more than shown, so ranking can pick the best). */
const CANDIDATES_PER_KIND = 25;

/**
 * One search across every requested kind (fetched one kind at a time), merged and ranked with the
 * shared ranking (`rankTargets`), so a category named like the query beats a hundred products that
 * mention it.
 * An empty query suggests (main pages, top categories, collections, brands); an empty query with a
 * `parent`, or with only categories requested, browses the category tree.
 */
export async function searchLinks(context: KindContext, input: LinkSearchInput): Promise<LinkSearchOutput> {
    const kinds = (input.kinds ?? LINK_KIND_KEYS).filter((kind) => SERVER_LINK_KINDS[kind]);
    const tokens = searchTokens(input.q);
    if (tokens.length === 0) {
        const browse = input.parent !== null || (kinds.length === 1 && kinds[0] === "category");
        if (browse) {
            const children = await categoryChildren(context, input.parent, Math.max(input.limit, 60));
            const trail = input.parent === null ? [] : await categoryTrail(context, input.parent);
            return { mode: "browse", results: children.map((entry) => entry.target), trail: trail.map((entry) => entry.target) };
        }
        const single = kinds.length === 1;
        const order = Object.keys(SUGGEST_LIMITS);
        kinds.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
        const lists = await eachKind(
            kinds,
            async (kind) =>
                (await SERVER_LINK_KINDS[kind]!.suggest?.(context, single ? input.limit : (SUGGEST_LIMITS[kind] ?? 0))) ?? [],
        );
        return {
            mode: "suggest",
            results: lists
                .flat()
                .map((entry) => entry.target)
                .slice(0, input.limit),
            trail: [],
        };
    }
    const lists = await eachKind(
        kinds,
        async (kind) => (await SERVER_LINK_KINDS[kind]!.search?.(context, tokens, CANDIDATES_PER_KIND)) ?? [],
    );
    /** Every candidate already matched in SQL, in some language; keep the ones whose label is in another. */
    const ranked = rankTargets(
        input.q,
        lists.flat().map((entry) => entry.target),
        { keepUnmatched: true },
    );
    return { mode: "search", results: ranked.slice(0, input.limit), trail: [] };
}

/**
 * Resolves entity references grouped by kind, one query per kind, one after another: the queries
 * share the request transaction's single connection.
 */
export async function resolveRefsByKind(context: KindContext, refs: readonly LinkRef[]): Promise<Map<string, ResolvedTarget>> {
    const byKind = new Map<EntityKind, number[]>();
    for (const ref of refs) byKind.set(ref.kind, [...new Set([...(byKind.get(ref.kind) ?? []), ref.id])]);
    const out = new Map<string, ResolvedTarget>();
    for (const [kind, ids] of byKind) {
        const resolver = SERVER_LINK_KINDS[kind]?.resolve;
        if (!resolver || ids.length === 0) continue;
        const found = await resolver(context, ids);
        for (const [id, target] of found) out.set(refKey(kind, id), target);
    }
    return out;
}

export interface ResolvedPath {
    input: string;
    /** The structured link the path stands for (`null` when the input is not a usable link). */
    link: LinkValue | null;
    target: LinkTarget | null;
}

/**
 * The batch resolve behind chips: entity refs (`category:12`) → display info, and pasted paths →
 * the structured link they mean (a slug path is looked up in this shop: `/category/phones` →
 * category 12). Unknown or foreign ids are left out.
 */
export async function resolveLinks(
    context: KindContext,
    refKeys: readonly string[],
    paths: readonly string[],
    shopHosts: readonly string[],
): Promise<{ targets: LinkTarget[]; paths: ResolvedPath[] }> {
    const refs = refKeys.map(parseRefKey).filter((ref): ref is LinkRef => ref !== null);
    const resolvedPaths: { input: string; link: LinkValue | null; ref: LinkRef | null }[] = [];
    for (const input of paths) {
        const parsed = parseLinkInput(input, { shopHosts });
        if (parsed.type === "invalid") {
            resolvedPaths.push({ input, link: null, ref: null });
            continue;
        }
        if (parsed.type === "lookup") {
            const id = await SERVER_LINK_KINDS[parsed.lookup]?.lookup?.(context, parsed.slug);
            if (id) {
                const ref = { kind: parsed.lookup, id };
                resolvedPaths.push({ input, link: { v: 1, kind: parsed.lookup, id } as LinkValue, ref });
                continue;
            }
        }
        resolvedPaths.push({ input, link: parsed.link, ref: linkRef(parsed.link) });
    }
    const all = [...refs, ...resolvedPaths.map((entry) => entry.ref).filter((ref): ref is LinkRef => ref !== null)];
    const found = await resolveRefsByKind(context, all);
    return {
        targets: refs.map((ref) => found.get(refKey(ref.kind, ref.id))?.target).filter((target) => target !== undefined),
        paths: resolvedPaths.map((entry) => ({
            input: entry.input,
            link: entry.link,
            target: entry.ref ? (found.get(refKey(entry.ref.kind, entry.ref.id))?.target ?? null) : null,
        })),
    };
}

/** Tenant check for writes: which refs exist in this shop, and whether a shopper can open them. */
export async function linkStates(refs: readonly LinkRef[]): Promise<Map<string, { published: boolean }>> {
    const context = await kindContext("fa", "default");
    const found = await resolveRefsByKind(context, refs);
    return new Map([...found.entries()].map(([key, value]) => [key, { published: value.target.published }]));
}

/** What the storefront needs to build each referenced link's URL in `locale`. */
export async function linkEntities(refs: readonly LinkRef[], locale: string): Promise<LinkEntities> {
    if (refs.length === 0) return {};
    const context = await kindContext(locale, "default");
    const found = await resolveRefsByKind(context, refs);
    const out: LinkEntities = {};
    for (const [key, value] of found) if (value.entity) out[key] = value.entity;
    return out;
}

/** Parses the `kinds` query parameter (unknown kinds are ignored; none → every kind). */
export function parseKinds(raw: string | undefined): LinkKind[] | null {
    if (!raw) return null;
    const kinds = raw
        .split(",")
        .map((kind) => kind.trim())
        .filter(isLinkKind);
    return kinds.length > 0 ? [...new Set(kinds)] : null;
}
