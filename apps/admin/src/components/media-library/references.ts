import { routes } from "#/lib/routes";

/**
 * «کاربردها»: where a media item is used, as `GET media/:id/references` returns it, and the pure
 * rules the media sheet and the delete confirm build on (one row per record, where each row
 * links to, which product name to offer as alt text). Unit-tested in `references.test.ts`.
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

/** One place the file is used (the wire shape). */
export interface MediaReference {
    kind: MediaReferenceKind;
    role: MediaReferenceRole;
    id: number | null;
    label: string | null;
    detail: string | null;
    trashed: boolean;
}

/** One record that uses the file, with every way it does (a product can show it twice). */
export interface MediaUsage {
    key: string;
    kind: MediaReferenceKind;
    id: number | null;
    label: string | null;
    detail: string | null;
    trashed: boolean;
    roles: MediaReferenceRole[];
    href: string;
}

/** The admin page that edits the record. Banners (design slides) and the logo / favicon are edited in the Composer. */
export function referenceHref(kind: MediaReferenceKind, id: number | null): string {
    switch (kind) {
        case "product":
            return id === null ? routes.products.list.generate() : routes.products.detail.generate({ id });
        case "category":
            return id === null
                ? routes.products.categories.generate()
                : routes.products.categories.generate(undefined, {
                      sheets: [{ sheet: "taxonomy.detail", entity: `category:${id}` }],
                  });
        case "brand":
            return id === null
                ? routes.products.brands.generate()
                : routes.products.brands.generate(undefined, { sheets: [{ sheet: "taxonomy.detail", entity: `brand:${id}` }] });
        case "collection":
            return id === null ? routes.marketing.collections.generate() : routes.marketing.collection.generate({ id });
        case "page":
            return id === null ? routes.pages.list.generate() : routes.pages.detail.generate({ id });
        case "order":
            return id === null ? routes.orders.list.generate() : routes.orders.detail.generate({ id });
        case "post":
            return id === null ? routes.posts.list.generate() : routes.posts.detail.generate({ id });
        case "post_category":
            return id === null
                ? routes.posts.categories.generate()
                : routes.posts.categories.generate(undefined, { sheets: [{ sheet: "posts.category", entity: String(id) }] });
        case "branding":
        case "banner":
        case "design":
            return routes.design.generate();
    }
}

/** Groups the references by record (kind + id; the design and branding are one row each), keeping the API's order. */
export function groupReferences(references: readonly MediaReference[]): MediaUsage[] {
    const out: MediaUsage[] = [];
    const byKey = new Map<string, MediaUsage>();
    for (const reference of references) {
        const key = `${reference.kind}:${reference.id ?? "-"}`;
        const existing = byKey.get(key);
        if (existing !== undefined) {
            if (!existing.roles.includes(reference.role)) existing.roles.push(reference.role);
            continue;
        }
        const usage: MediaUsage = {
            key,
            kind: reference.kind,
            id: reference.id,
            label: reference.label,
            detail: reference.role === "variation" || reference.role === "download" ? null : reference.detail,
            trashed: reference.trashed,
            roles: [reference.role],
            href: referenceHref(reference.kind, reference.id),
        };
        byKey.set(key, usage);
        out.push(usage);
    }
    return out;
}

/**
 * The product name to offer as alt text («استفاده از نام محصول»): the product that features the
 * file, else the first product that shows it, when it differs from the current alt. `null` when
 * no product uses it.
 */
export function suggestedAlt(references: readonly MediaReference[], currentAlt: string): string | null {
    const products = references.filter((ref) => ref.kind === "product" && ref.label !== null && ref.role !== "download");
    const pick = products.find((ref) => ref.role === "featured") ?? products[0];
    const label = pick?.label?.trim() ?? "";
    if (label.length === 0 || label === currentAlt.trim()) return null;
    return label;
}

/**
 * Format shown in the facts strip: the stored format (WebP, SVG, PDF…) from the MIME type, and the
 * uploaded file's extension when it differs (raster uploads are re-encoded to WebP, so a «.jpg»
 * name next to «WebP» is expected, not an error).
 */
export function mediaFormat(mime: string | null, filename: string): { format: string | null; convertedFrom: string | null } {
    const subtype = mime?.split("/")[1]?.split(";")[0]?.trim() ?? "";
    const format = formatName(subtype);
    const extension = /\.([a-z0-9]{2,5})$/i.exec(filename)?.[1]?.toLowerCase() ?? null;
    if (format === null || extension === null) return { format, convertedFrom: null };
    const same = EXTENSION_ALIASES[extension] ?? extension;
    return {
        format,
        convertedFrom: same === subtype.toLowerCase() || same === format.toLowerCase() ? null : extension.toUpperCase(),
    };
}

const EXTENSION_ALIASES: Record<string, string> = { jpg: "jpeg", jpe: "jpeg", svg: "svg+xml", tif: "tiff", htm: "html" };

const FORMAT_NAMES: Record<string, string> = {
    webp: "WebP",
    jpeg: "JPEG",
    png: "PNG",
    gif: "GIF",
    "svg+xml": "SVG",
    avif: "AVIF",
    tiff: "TIFF",
    pdf: "PDF",
    mp4: "MP4",
    mpeg: "MPEG",
    zip: "ZIP",
    csv: "CSV",
};

function formatName(subtype: string): string | null {
    if (subtype.length === 0) return null;
    return FORMAT_NAMES[subtype.toLowerCase()] ?? (subtype.length <= 6 ? subtype.toUpperCase() : null);
}
