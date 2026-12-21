import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Where a media library item is used, inside the current shop.
 *
 * Every place that stores a media id (or, for product descriptions, the file's URL) is one branch of
 * a single `UNION ALL` query that yields `(media_id, kind, role, record_id, sub_id)` rows:
 *
 * - foreign keys: product gallery images (the first by position is the featured image), variation
 *   images, downloadable files, category / brand / collection images, a content page's social (OG)
 *   image, the PDF of an order document, a blog post's cover and social (OG) image, and a blog
 *   category's cover;
 * - settings: the branding logo and favicon (`settings.branding.{logo,favicon}_media_id`) and the
 *   sales invoices' stamp and signature (`settings.sales_invoices.{stamp,signature}_media_id`), all
 *   kind `branding`;
 * - documents: `{ media_id }` objects anywhere in the storefront design (draft and published) and in
 *   content pages and blog posts (draft, live version and pending scheduled publish), found with
 *   `jsonb_path_query` (a post gallery's items carry `media_id` too).
 *   In the storefront design, slide artwork (the banner sections' desktop and mobile images) is kind
 *   `banner`, everything else (theme identity, section images) kind `design`;
 * - HTML: an `<img src>` in a product's description or short description that is the file's URL or
 *   one of its variants' URLs.
 *
 * The same rows back the item's references list (`GET media/:id/references`), the per-row usage
 * count on the library list and its «استفاده‌نشده» filter, so the three never disagree. Every
 * branch filters on `tenant_id` explicitly (RLS also applies under the runtime role) and, when
 * asked about specific items, on the media id, so the planner can use the FK indexes.
 */

export type MediaReferenceKind =
    | "product"
    | "category"
    | "brand"
    | "collection"
    | "banner"
    | "page"
    | "design"
    | "branding"
    | "order"
    | "post"
    | "post_category";

export type MediaReferenceRole =
    | "featured"
    | "gallery"
    | "variation"
    | "download"
    | "description"
    | "image"
    | "cover"
    | "og_image"
    | "content_draft"
    | "content_published"
    | "content_scheduled"
    | "design_draft"
    | "design_published"
    | "logo"
    | "favicon"
    | "invoice_stamp"
    | "invoice_signature"
    | "document";

/** One place a media item is used, as `GET media/:id/references` returns it. */
export interface MediaReference {
    kind: MediaReferenceKind;
    role: MediaReferenceRole;
    /** The record to open (product, category, page, post, order…); `null` for the design, its banners and branding. */
    id: number | null;
    /** The record's name in the request locale (falling back to Persian); `null` when it has none. */
    label: string | null;
    /** A second fact: the variation's SKU, the download's label, the page's or post's slug. */
    detail: string | null;
    /** The record is in the trash (products, pages, posts). */
    trashed: boolean;
}

interface UsageRow {
    media_id: string | number;
    kind: MediaReferenceKind;
    role: MediaReferenceRole;
    record_id: string | number | null;
    sub_id: string | number | null;
}

/** `{ media_id }` values anywhere in a Composer document (sections, slides, theme identity). */
const MEDIA_ID_PATH = '$.**.media_id ? (@.type() == "number")';
/** The artwork of every slide in a Composer document (`image` and `mobile_image` of a `slides` item). */
const SLIDE_MEDIA_PATH = '$.**.slides[*].*.media_id ? (@.type() == "number")';
/** The `src` of each `<img>` in product HTML (bound, because knex reads a bare `?` as a placeholder). */
const IMG_SRC_PATTERN = '<img[^>]*[[:space:]]src="([^"?#]+)';

/** Display order of the kinds in the references list. */
const KIND_ORDER: MediaReferenceKind[] = [
    "product",
    "category",
    "brand",
    "collection",
    "page",
    "post",
    "post_category",
    "banner",
    "design",
    "branding",
    "order",
];

interface Branch {
    sql: string;
    bindings: unknown[];
}

/**
 * The usage rows as one SQL statement. `mediaIds` narrows every branch to those items (the
 * references list and the per-page counts); `null` covers the whole library (the unused filter).
 */
export function usageSql(mediaIds: readonly number[] | null): Branch {
    const tenant = String(currentTenantId());
    const ids = mediaIds === null ? null : mediaIds.map((id) => String(id));
    /** `AND <column> = ANY(?)` when narrowed, else nothing. */
    const only = (column: string): Branch =>
        ids === null ? { sql: "", bindings: [] } : { sql: ` AND ${column} = ANY(?::bigint[])`, bindings: [ids] };

    const branches: Branch[] = [];
    const add = (sql: string, ...parts: Array<unknown[] | Branch>) => {
        const bindings: unknown[] = [];
        let text = sql;
        for (const part of parts) {
            if (Array.isArray(part)) bindings.push(...part);
            else {
                text = text.replace("{only}", part.sql);
                bindings.push(...part.bindings);
            }
        }
        branches.push({ sql: text, bindings });
    };

    add(
        `SELECT pi.media_id, 'product' AS kind,
                CASE WHEN EXISTS (
                    SELECT 1 FROM product_images f
                    WHERE f.product_id = pi.product_id AND (f.position < pi.position OR (f.position = pi.position AND f.id < pi.id))
                ) THEN 'gallery' ELSE 'featured' END AS role,
                pi.product_id AS record_id, NULL::bigint AS sub_id
         FROM product_images pi WHERE pi.tenant_id = ?{only}`,
        [tenant],
        only("pi.media_id"),
    );
    add(
        `SELECT v.image_media_id, 'product', 'variation', v.product_id, v.id
         FROM product_variations v WHERE v.tenant_id = ? AND v.image_media_id IS NOT NULL AND v.deleted_at IS NULL{only}`,
        [tenant],
        only("v.image_media_id"),
    );
    add(
        `SELECT d.media_id, 'product', 'download', d.product_id, d.id FROM product_downloads d WHERE d.tenant_id = ?{only}`,
        [tenant],
        only("d.media_id"),
    );
    /** Product HTML: an `<img src>` equal to the file's URL or one of its variants' URLs. */
    const mediaOnly = ids === null ? "" : " AND m.id = ANY(?::bigint[])";
    const mediaBindings = ids === null ? [tenant] : [tenant, ids];
    branches.push({
        sql: `SELECT DISTINCT u.media_id, 'product', 'description', s.product_id, NULL::bigint
         FROM (
             SELECT pt.product_id,
                    (regexp_matches(coalesce(pt.description, '') || ' ' || coalesce(pt.short_description, ''), ?, 'g'))[1] AS src
             FROM product_translations pt
             WHERE pt.tenant_id = ? AND (pt.description LIKE '%<img%' OR pt.short_description LIKE '%<img%')
         ) s
         JOIN (
             SELECT m.id AS media_id, m.url FROM media m WHERE m.tenant_id = ?${mediaOnly}
             UNION ALL
             SELECT m.id, variant.value ->> 'url'
             FROM media m
             CROSS JOIN LATERAL jsonb_each(
                 CASE WHEN jsonb_typeof(m.attributes -> 'variants') = 'object' THEN m.attributes -> 'variants' ELSE '{}'::jsonb END
             ) AS variant
             WHERE m.tenant_id = ?${mediaOnly}
         ) u ON u.url = s.src`,
        bindings: [IMG_SRC_PATTERN, tenant, ...mediaBindings, ...mediaBindings],
    });
    /** Tenants' own tables with one nullable image column. */
    for (const [table, column, kind, role] of [
        ["product_categories", "image_media_id", "category", "image"],
        ["product_brands", "image_media_id", "brand", "image"],
        ["collections", "image_media_id", "collection", "image"],
        ["shop_pages", "og_image_id", "page", "og_image"],
        ["shop_posts", "cover_media_id", "post", "cover"],
        ["shop_posts", "og_image_id", "post", "og_image"],
        ["shop_post_categories", "cover_media_id", "post_category", "cover"],
    ] as const) {
        add(
            `SELECT t.${column}, '${kind}', '${role}', t.id, NULL::bigint FROM ${table} t
             WHERE t.tenant_id = ? AND t.${column} IS NOT NULL{only}`,
            [tenant],
            only(`t.${column}`),
        );
    }
    add(
        `SELECT od.pdf_media_id, 'order', 'document', od.order_id, od.id FROM order_documents od
         WHERE od.tenant_id = ? AND od.pdf_media_id IS NOT NULL{only}`,
        [tenant],
        only("od.pdf_media_id"),
    );
    add(
        `SELECT b.media_id, 'branding', b.role, NULL::bigint, NULL::bigint
         FROM (
             SELECT CASE
                        WHEN jsonb_typeof(s.value) = 'number' THEN (s.value #>> '{}')::bigint
                        WHEN jsonb_typeof(s.value) = 'string' AND (s.value #>> '{}') ~ '^[0-9]{1,18}$' THEN (s.value #>> '{}')::bigint
                    END AS media_id,
                    CASE s.key
                        WHEN 'logo_media_id' THEN 'logo'
                        WHEN 'favicon_media_id' THEN 'favicon'
                        WHEN 'stamp_media_id' THEN 'invoice_stamp'
                        ELSE 'invoice_signature'
                    END AS role
             FROM settings s
             WHERE s.tenant_id = ?
               AND ((s.group_key = 'branding' AND s.key IN ('logo_media_id', 'favicon_media_id'))
                 OR (s.group_key = 'sales_invoices' AND s.key IN ('stamp_media_id', 'signature_media_id')))
         ) b
         WHERE b.media_id IS NOT NULL{only}`,
        [tenant],
        only("b.media_id"),
    );
    /**
     * Composer documents: `jsonb_path_query` yields the `media_id`s of `path` in each document, less
     * those of `except` (the storefront design's slide artwork is its own kind).
     */
    const hits = "SELECT (hit #>> '{}')::bigint AS media_id FROM jsonb_path_query(doc, ?::jsonpath) AS hit";
    const documentBranch = (select: string, from: string, role: string, record: string, path = MEDIA_ID_PATH, except?: string) =>
        add(
            `SELECT DISTINCT j.media_id, '${select}', '${role}', ${record}, NULL::bigint
             FROM ${from}
             CROSS JOIN LATERAL (${except === undefined ? hits : `${hits} EXCEPT ${hits}`}) j
             WHERE TRUE{only}`,
            except === undefined ? [path] : [path, except],
            only("j.media_id"),
        );
    const designDrafts = `(SELECT d.draft AS doc FROM storefront_designs d WHERE d.tenant_id = ${placeholder(tenant)}) docs`;
    const designPublished = `(SELECT v.document AS doc FROM storefront_designs d JOIN storefront_design_versions v ON v.id = d.published_version_id
          WHERE d.tenant_id = ${placeholder(tenant)}) docs`;
    documentBranch("design", designDrafts, "design_draft", "NULL::bigint", MEDIA_ID_PATH, SLIDE_MEDIA_PATH);
    documentBranch("design", designPublished, "design_published", "NULL::bigint", MEDIA_ID_PATH, SLIDE_MEDIA_PATH);
    documentBranch("banner", designDrafts, "design_draft", "NULL::bigint", SLIDE_MEDIA_PATH);
    documentBranch("banner", designPublished, "design_published", "NULL::bigint", SLIDE_MEDIA_PATH);
    documentBranch(
        "page",
        `(SELECT p.id, p.draft AS doc FROM shop_pages p WHERE p.tenant_id = ${placeholder(tenant)}) docs`,
        "content_draft",
        "docs.id",
    );
    documentBranch(
        "page",
        `(SELECT p.id, v.document AS doc FROM shop_pages p JOIN shop_page_versions v ON v.id = p.published_version_id
          WHERE p.tenant_id = ${placeholder(tenant)}) docs`,
        "content_published",
        "docs.id",
    );
    documentBranch(
        "page",
        `(SELECT p.id, p.scheduled_document AS doc FROM shop_pages p
          WHERE p.tenant_id = ${placeholder(tenant)} AND p.scheduled_document IS NOT NULL) docs`,
        "content_scheduled",
        "docs.id",
    );
    documentBranch(
        "post",
        `(SELECT p.id, p.draft AS doc FROM shop_posts p WHERE p.tenant_id = ${placeholder(tenant)}) docs`,
        "content_draft",
        "docs.id",
    );
    documentBranch(
        "post",
        `(SELECT p.id, v.document AS doc FROM shop_posts p
          JOIN shop_post_versions v ON v.tenant_id = p.tenant_id AND v.post_id = p.id AND v.id = p.published_version_id
          WHERE p.tenant_id = ${placeholder(tenant)}) docs`,
        "content_published",
        "docs.id",
    );
    documentBranch(
        "post",
        `(SELECT p.id, p.scheduled_document AS doc FROM shop_posts p
          WHERE p.tenant_id = ${placeholder(tenant)} AND p.scheduled_document IS NOT NULL) docs`,
        "content_scheduled",
        "docs.id",
    );

    return {
        sql: branches.map((branch) => `(${branch.sql})`).join("\nUNION ALL\n"),
        bindings: branches.flatMap((branch) => branch.bindings),
    };
}

/**
 * The tenant id inlined as a numeric literal. Only ever a bigint from the tenant context (never
 * request input), so inlining is safe, and it keeps the document branches' binding order simple.
 */
function placeholder(tenant: string): string {
    if (!/^[0-9]+$/.test(tenant)) throw new Error("tenant id must be numeric");
    return tenant;
}

/** A row's identity in the count (the references list returns one entry per identity). */
const IDENTITY_SQL = `u.kind || ':' || u.role || ':' || coalesce(u.record_id, 0) || ':' || coalesce(u.sub_id, 0)`;

/** How many places use each of `mediaIds` (missing ids are unused, `0`). */
export async function mediaUsageCounts(mediaIds: readonly number[]): Promise<Map<number, number>> {
    const counts = new Map<number, number>();
    if (mediaIds.length === 0) return counts;
    const usage = usageSql(mediaIds);
    const result = await currentTrx().rawQuery(
        `SELECT u.media_id, count(DISTINCT ${IDENTITY_SQL})::int AS uses FROM (${usage.sql}) u GROUP BY u.media_id`,
        usage.bindings as never[],
    );
    for (const row of (result.rows ?? []) as Array<{ media_id: string | number; uses: number }>) {
        counts.set(Number(row.media_id), Number(row.uses));
    }
    return counts;
}

/** A `WHERE` fragment (and its bindings) keeping only library items used nowhere. */
export function unusedMediaClause(): Branch {
    const usage = usageSql(null);
    return {
        sql: `media.id NOT IN (SELECT u.media_id FROM (${usage.sql}) u WHERE u.media_id IS NOT NULL)`,
        bindings: usage.bindings,
    };
}

/**
 * The library's smart groups: filters over the usage rows, never folders (a file can be in several
 * groups and in one folder at the same time). `unused` is the complement of every group.
 */
export const MEDIA_GROUPS = {
    products: ["product"],
    banners: ["banner"],
    design: ["design", "branding"],
    pages: ["page"],
    categories: ["category"],
    brands: ["brand"],
    collections: ["collection"],
    posts: ["post", "post_category"],
} as const satisfies Record<string, readonly MediaReferenceKind[]>;

export type MediaGroup = keyof typeof MEDIA_GROUPS | "unused";

export const MEDIA_GROUP_KEYS = [...(Object.keys(MEDIA_GROUPS) as Array<keyof typeof MEDIA_GROUPS>), "unused"] as const;

/** A `WHERE` fragment keeping the library items of one smart group. */
export function mediaGroupClause(group: MediaGroup): Branch {
    if (group === "unused") return unusedMediaClause();
    const usage = usageSql(null);
    return {
        sql: `media.id IN (SELECT u.media_id FROM (${usage.sql}) u WHERE u.kind = ANY(?::text[]))`,
        bindings: [...usage.bindings, [...MEDIA_GROUPS[group]]],
    };
}

/**
 * How many library items each smart group holds (a file used by a product and a banner counts in
 * both), and how many are used nowhere. One pass over the usage rows, joined to `media` so a
 * dangling id in a design document never counts.
 */
export async function mediaGroupCounts(): Promise<Record<MediaGroup, number>> {
    const usage = usageSql(null);
    const cases = Object.entries(MEDIA_GROUPS)
        .map(([group, kinds]) => `WHEN u.kind IN (${kinds.map((kind) => `'${kind}'`).join(", ")}) THEN '${group}'`)
        .join(" ");
    const tenant = String(currentTenantId());
    const result = await currentTrx().rawQuery(
        `WITH used AS (
             SELECT DISTINCT u.media_id, CASE ${cases} END AS grp
             FROM (${usage.sql}) u
             JOIN media m ON m.id = u.media_id AND m.tenant_id = ?
         )
         SELECT grp, count(DISTINCT media_id)::int AS total FROM used GROUP BY grp
         UNION ALL
         SELECT '__used', count(DISTINCT media_id)::int FROM used
         UNION ALL
         SELECT '__all', count(*)::int FROM media WHERE tenant_id = ?`,
        [...usage.bindings, tenant, tenant] as never[],
    );
    const totals = new Map<string, number>();
    for (const row of (result.rows ?? []) as Array<{ grp: string | null; total: number }>) {
        if (row.grp !== null) totals.set(row.grp, Number(row.total));
    }
    return {
        products: totals.get("products") ?? 0,
        banners: totals.get("banners") ?? 0,
        design: totals.get("design") ?? 0,
        pages: totals.get("pages") ?? 0,
        categories: totals.get("categories") ?? 0,
        brands: totals.get("brands") ?? 0,
        collections: totals.get("collections") ?? 0,
        posts: totals.get("posts") ?? 0,
        unused: (totals.get("__all") ?? 0) - (totals.get("__used") ?? 0),
    };
}

/**
 * Every place `mediaId` is used, named in `locale` (falling back to Persian), in a stable order:
 * by kind, then by name.
 */
export async function mediaReferences(mediaId: number, locale: string): Promise<MediaReference[]> {
    const usage = usageSql([mediaId]);
    const result = await currentTrx().rawQuery(
        `SELECT DISTINCT u.kind, u.role, u.record_id, u.sub_id FROM (${usage.sql}) u`,
        usage.bindings as never[],
    );
    const rows = (result.rows ?? []) as UsageRow[];
    if (rows.length === 0) return [];

    const idsOf = (kind: MediaReferenceKind) => [
        ...new Set(rows.filter((row) => row.kind === kind && row.record_id !== null).map((row) => Number(row.record_id))),
    ];
    const subIdsOf = (role: MediaReferenceRole) => [
        ...new Set(rows.filter((row) => row.role === role && row.sub_id !== null).map((row) => Number(row.sub_id))),
    ];
    const names = await loadNames(
        {
            product: idsOf("product"),
            category: idsOf("category"),
            brand: idsOf("brand"),
            collection: idsOf("collection"),
            page: idsOf("page"),
            post: idsOf("post"),
            post_category: idsOf("post_category"),
            order: idsOf("order"),
            variation: subIdsOf("variation"),
            download: subIdsOf("download"),
        },
        locale,
    );

    const references = rows.map((row): MediaReference => {
        const id = row.record_id === null ? null : Number(row.record_id);
        const record = id === null ? undefined : names.records.get(`${row.kind}:${id}`);
        let detail: string | null = record?.detail ?? null;
        if (row.role === "variation" && row.sub_id !== null) detail = names.subs.get(`variation:${Number(row.sub_id)}`) ?? null;
        if (row.role === "download" && row.sub_id !== null) detail = names.subs.get(`download:${Number(row.sub_id)}`) ?? null;
        return {
            kind: row.kind,
            role: row.role,
            id,
            label: record?.label ?? null,
            detail,
            trashed: record?.trashed ?? false,
        };
    });
    return references.sort(
        (a, b) =>
            KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
            (a.label ?? "").localeCompare(b.label ?? "", locale) ||
            (a.id ?? 0) - (b.id ?? 0) ||
            a.role.localeCompare(b.role),
    );
}

interface RecordName {
    label: string | null;
    detail: string | null;
    trashed: boolean;
}

/** One translated name per record: the request locale's, else Persian's, else any. */
function pickName(
    rows: Array<{ id: string | number; locale: string; name: string | null }>,
    locale: string,
): Map<number, string | null> {
    const out = new Map<number, string | null>();
    const rank = (value: string) => (value === locale ? 0 : value === "fa" ? 1 : 2);
    const best = new Map<number, { rank: number; name: string | null }>();
    for (const row of rows) {
        const id = Number(row.id);
        const name = row.name !== null && row.name.trim().length > 0 ? row.name : null;
        if (name === null) continue;
        const current = best.get(id);
        const r = rank(row.locale);
        if (current === undefined || r < current.rank) best.set(id, { rank: r, name });
    }
    for (const [id, value] of best) out.set(id, value.name);
    return out;
}

/** Names and secondary facts for the referenced records, one query per kind that has any. */
async function loadNames(
    ids: Record<
        "product" | "category" | "brand" | "collection" | "page" | "post" | "post_category" | "order" | "variation" | "download",
        number[]
    >,
    locale: string,
): Promise<{ records: Map<string, RecordName>; subs: Map<string, string | null> }> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    const records = new Map<string, RecordName>();
    const subs = new Map<string, string | null>();
    const set = (kind: string, id: number, value: RecordName) => records.set(`${kind}:${id}`, value);

    if (ids.product.length > 0) {
        const products = await trx
            .from("products")
            .where("tenant_id", tenant)
            .whereIn("id", ids.product)
            .select("id", "sku", "deleted_at");
        const translations = await trx
            .from("product_translations")
            .where("tenant_id", tenant)
            .whereIn("product_id", ids.product)
            .select("product_id as id", "locale", "name");
        const named = pickName(translations, locale);
        for (const row of products as Array<{ id: string | number; sku: string | null; deleted_at: unknown }>) {
            set("product", Number(row.id), {
                label: named.get(Number(row.id)) ?? null,
                detail: row.sku,
                trashed: row.deleted_at !== null,
            });
        }
    }
    for (const [kind, table, key] of [
        ["category", "product_category_translations", "category_id"],
        ["brand", "product_brand_translations", "brand_id"],
    ] as const) {
        if (ids[kind].length === 0) continue;
        const rows = await trx
            .from(table)
            .where("tenant_id", tenant)
            .whereIn(key, ids[kind])
            .select(`${key} as id`, "locale", "name");
        const named = pickName(rows, locale);
        for (const id of ids[kind]) set(kind, id, { label: named.get(id) ?? null, detail: null, trashed: false });
    }
    if (ids.collection.length > 0) {
        const rows = await trx
            .from("collection_translations")
            .where("tenant_id", tenant)
            .whereIn("collection_id", ids.collection)
            .select("collection_id as id", "locale", "title as name");
        const named = pickName(rows, locale);
        for (const id of ids.collection) set("collection", id, { label: named.get(id) ?? null, detail: null, trashed: false });
    }
    if (ids.page.length > 0) {
        const pages = await trx
            .from("shop_pages")
            .where("tenant_id", tenant)
            .whereIn("id", ids.page)
            .select("id", "slug", "deleted_at");
        const translations = await trx
            .from("shop_page_translations")
            .where("tenant_id", tenant)
            .whereIn("page_id", ids.page)
            .select("page_id as id", "locale", "title as name");
        const named = pickName(translations, locale);
        for (const row of pages as Array<{ id: string | number; slug: string; deleted_at: unknown }>) {
            set("page", Number(row.id), {
                label: named.get(Number(row.id)) ?? null,
                detail: row.slug,
                trashed: row.deleted_at !== null,
            });
        }
    }
    if (ids.post.length > 0) {
        const posts = await trx
            .from("shop_posts")
            .where("tenant_id", tenant)
            .whereIn("id", ids.post)
            .select("id", "slug", "deleted_at");
        const translations = await trx
            .from("shop_post_translations")
            .where("tenant_id", tenant)
            .whereIn("post_id", ids.post)
            .select("post_id as id", "locale", "title as name");
        const named = pickName(translations, locale);
        for (const row of posts as Array<{ id: string | number; slug: string; deleted_at: unknown }>) {
            set("post", Number(row.id), {
                label: named.get(Number(row.id)) ?? null,
                detail: row.slug,
                trashed: row.deleted_at !== null,
            });
        }
    }
    if (ids.post_category.length > 0) {
        const rows = await trx
            .from("shop_post_category_translations")
            .where("tenant_id", tenant)
            .whereIn("category_id", ids.post_category)
            .select("category_id as id", "locale", "name");
        const named = pickName(rows, locale);
        for (const id of ids.post_category)
            set("post_category", id, { label: named.get(id) ?? null, detail: null, trashed: false });
    }
    if (ids.order.length > 0) {
        const rows = (await trx
            // oxlint-disable-next-line raayti/orders-listed-scope -- labels orders by id for the files they hold
            .from("orders")
            .where("tenant_id", tenant)
            .whereIn("id", ids.order)
            .select("id", "order_number")) as Array<{ id: string | number; order_number: string | number | null }>;
        for (const row of rows) {
            const number = row.order_number === null ? null : String(row.order_number);
            set("order", Number(row.id), { label: number, detail: null, trashed: false });
        }
    }
    if (ids.variation.length > 0) {
        const rows = (await trx
            .from("product_variations")
            .where("tenant_id", tenant)
            .whereIn("id", ids.variation)
            .select("id", "sku")) as Array<{ id: string | number; sku: string | null }>;
        for (const row of rows) subs.set(`variation:${Number(row.id)}`, row.sku);
    }
    if (ids.download.length > 0) {
        const rows = (await trx
            .from("product_downloads")
            .where("tenant_id", tenant)
            .whereIn("id", ids.download)
            .select("id", "file_label")) as Array<{ id: string | number; file_label: string | null }>;
        for (const row of rows) subs.set(`download:${Number(row.id)}`, row.file_label);
    }
    return { records, subs };
}
