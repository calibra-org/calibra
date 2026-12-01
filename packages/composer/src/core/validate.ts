import { type LinkRef, refKey } from "@calibra/links";

import { type CollectedRefs, checkField, emptyRefs, type FieldDefinition, settingsDefaults } from "./fields";
import { canonicalJson, isValidId, utf8Length } from "./ids";
import { pageDefinitionOf, SITE_SCOPE, sectionDefinitionOf, type TemplateManifest, type ZoneDefinition } from "./manifest";
import { checkTheme } from "./theme";
import type { DesignDocument, Issue, PageComposition, SectionInstance, SiteComposition } from "./types";

/**
 * The validator. One walk over the document serves both directions:
 *
 * - **write** (`validateDocument` / `validateDesign`): anything outside the template's registry or
 *   its constraints is an **error** (the API answers 422); soft problems are **warnings** (saved,
 *   shown as hints). Unknown setting keys are dropped, never rejected (forward compatibility).
 * - **read** (`normalizeDesign`): never fails. Unknown or misplaced sections are skipped, invalid
 *   settings fall back to their defaults, extra copies past a unique limit are dropped. A broken
 *   stored design can never break a shop page.
 *
 * A document has two kinds of scope: each page (`pages.<key>`) and the site (`site`, the regions
 * every page shows, like the footer). Both are walked by the same rules; section ids are unique
 * across the whole document.
 */
export interface ValidationResult {
    ok: boolean;
    errors: Issue[];
    warnings: Issue[];
    /** The canonical document (normalized values, unknown keys dropped). */
    document: DesignDocument;
    /** Tenant references to check against the shop's data. */
    refs: CollectedRefs;
}

export interface ValidateOptions {
    /** The clock for slide schedules ("every slide expired" warning). */
    now?: number;
}

type Mode = "write" | "read";

/** The current document schema version (`2`: adds the site-wide `site` regions). */
export const DESIGN_SCHEMA = 2;

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The site composition the manifest's defaults describe (empty when the template has none). */
export function defaultSite(manifest: TemplateManifest): SiteComposition {
    return manifest.site ? manifest.site.defaultComposition() : { zones: {}, settings: {} };
}

/** The document the manifest's defaults describe (what a shop renders before any edit). */
export function defaultDesign(manifest: TemplateManifest, theme = manifest.theme.defaults()): DesignDocument {
    const pages: Record<string, PageComposition> = {};
    for (const [key, page] of Object.entries(manifest.pages)) pages[key] = page.defaultComposition();
    return { schema: DESIGN_SCHEMA, template: manifest.template, theme, site: defaultSite(manifest), pages };
}

/**
 * Upgrades a stored document to the current schema without validating anything else: version 1
 * (no `site`) gains the template's default site composition, so a shop that never edited its footer
 * keeps today's. Anything else is returned as is (the validator judges it). Pure: the API's data
 * migration and the read path both use it.
 */
export function upgradeDocument(input: unknown, manifest: TemplateManifest): unknown {
    if (!isRecord(input) || input.schema !== 1) return input;
    const { site: _ignored, ...rest } = input;
    return { ...rest, schema: DESIGN_SCHEMA, site: defaultSite(manifest) };
}

function normalizeHidden(raw: unknown): SectionInstance["hidden"] | undefined | "invalid" {
    if (raw === undefined || raw === null) return undefined;
    if (!isRecord(raw)) return "invalid";
    const out: { mobile?: boolean; desktop?: boolean } = {};
    for (const device of ["mobile", "desktop"] as const) {
        const value = raw[device];
        if (value === undefined || value === false) continue;
        if (value !== true) return "invalid";
        out[device] = true;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** What one scope (a page, or the site) is checked against. */
interface ScopeSpec {
    /** The key section definitions name in `pages` (`home`, or {@link SITE_SCOPE}). */
    key: string;
    path: (string | number)[];
    /** The scope's zones; site zones a page only shows (`site: true`) are skipped: they belong to the site. */
    zones: ZoneDefinition[];
    settings: FieldDefinition[];
    maxSections: number;
    defaultComposition(): PageComposition;
}

interface WalkState {
    manifest: TemplateManifest;
    errors: Issue[];
    warnings: Issue[];
    refs: CollectedRefs;
    seenIds: Set<string>;
    now: number;
}

function walkSection(
    rawSection: unknown,
    at: (string | number)[],
    zone: ZoneDefinition,
    scope: ScopeSpec,
    perType: Map<string, number>,
    state: WalkState,
): SectionInstance | null {
    const { manifest, errors, warnings, refs, seenIds, now } = state;
    if (!isRecord(rawSection)) {
        errors.push({ code: "invalid_document", path: at });
        return null;
    }
    const id = rawSection.id;
    if (!isValidId(id)) {
        errors.push({ code: "bad_id", path: [...at, "id"] });
        return null;
    }
    if (seenIds.has(id)) {
        errors.push({ code: "duplicate_id", path: [...at, "id"] });
        return null;
    }
    const type = String(rawSection.type ?? "");
    const definition = sectionDefinitionOf(manifest, type);
    if (!definition) {
        errors.push({ code: "unknown_section_type", path: [...at, "type"], params: { type } });
        return null;
    }
    if (!definition.pages.includes(scope.key)) {
        errors.push({ code: "section_not_allowed_on_page", path: [...at, "type"], params: { type } });
        return null;
    }
    if (!zone.accepts.includes(type) || !definition.zones.includes(zone.key)) {
        errors.push({ code: "section_not_allowed_in_zone", path: [...at, "type"], params: { type, zone: zone.key } });
        return null;
    }
    const count = (perType.get(type) ?? 0) + 1;
    if (definition.limits.maxPerPage !== undefined && count > definition.limits.maxPerPage) {
        errors.push({ code: "max_per_page", path: at, params: { type, max: definition.limits.maxPerPage } });
        return null;
    }
    perType.set(type, count);
    seenIds.add(id);

    let settingsIn = isRecord(rawSection.settings) ? rawSection.settings : {};
    const version = typeof rawSection.v === "number" ? rawSection.v : definition.v;
    if (version < definition.v && definition.migrate) settingsIn = definition.migrate(version, settingsIn);
    const settings: Record<string, unknown> = {};
    for (const field of definition.settings) {
        const fieldPath = [...at, "settings", field.key];
        const fieldRefs = emptyRefs();
        const check = checkField(field, settingsIn[field.key], fieldPath, fieldRefs, {
            allowedTones: manifest.theme.tones,
            now,
        });
        if (check.errors.length > 0) {
            errors.push(...check.errors);
            settings[field.key] = settingsDefaults([field])[field.key];
        } else {
            settings[field.key] = check.value;
            warnings.push(...check.warnings);
            refs.media.push(...fieldRefs.media);
            refs.collections.push(...fieldRefs.collections);
            refs.categories.push(...fieldRefs.categories);
            refs.links.push(...fieldRefs.links);
        }
    }
    const hidden = normalizeHidden(rawSection.hidden);
    const section: SectionInstance = { id, type, v: definition.v, settings };
    if (hidden === "invalid" || (hidden && !definition.deviceVisibility)) {
        errors.push({ code: "setting_invalid", path: [...at, "hidden"] });
    } else if (hidden) {
        section.hidden = hidden;
        if (hidden.mobile && hidden.desktop) warnings.push({ code: "hidden_everywhere", path: at });
    }
    return section;
}

/** Checks one scope's raw composition and returns its canonical form. */
function walkScope(raw: unknown, scope: ScopeSpec, state: WalkState): PageComposition {
    const { manifest, errors, warnings, refs, seenIds, now } = state;
    if (!isRecord(raw)) {
        const composition = scope.defaultComposition();
        for (const zone of Object.values(composition.zones)) for (const section of zone) seenIds.add(section.id);
        return composition;
    }
    const composition: PageComposition = { zones: {}, settings: {} };
    const zonesIn = isRecord(raw.zones) ? raw.zones : {};
    for (const zoneKey of Object.keys(zonesIn)) {
        const zone = scope.zones.find((z) => z.key === zoneKey);
        if (!zone || (zone.site && scope.key !== SITE_SCOPE))
            errors.push({ code: "unknown_zone", path: [...scope.path, "zones", zoneKey] });
        else if (zone.locked) errors.push({ code: "locked_zone", path: [...scope.path, "zones", zoneKey] });
    }

    const perType = new Map<string, number>();
    let count = 0;
    for (const zone of scope.zones) {
        if (zone.locked || (zone.site && scope.key !== SITE_SCOPE)) continue;
        const zonePath = [...scope.path, "zones", zone.key];
        const rawList = Object.hasOwn(zonesIn, zone.key) ? zonesIn[zone.key] : undefined;
        if (rawList !== undefined && !Array.isArray(rawList)) errors.push({ code: "invalid_document", path: zonePath });
        const items = Array.isArray(rawList) ? rawList : [];
        const list: SectionInstance[] = [];
        items.forEach((rawSection, index) => {
            const section = walkSection(rawSection, [...zonePath, index], zone, scope, perType, state);
            if (section) list.push(section);
        });
        if (zone.max !== undefined && list.length > zone.max) {
            errors.push({ code: "zone_max", path: zonePath, params: { max: zone.max } });
        }
        if (zone.min !== undefined && list.length < zone.min) {
            errors.push({ code: "zone_min", path: zonePath, params: { min: zone.min } });
        }
        count += items.length;
        composition.zones[zone.key] = list;
    }
    if (count > scope.maxSections) {
        errors.push({ code: "page_max_sections", path: scope.path, params: { max: scope.maxSections } });
    }
    for (const [type, definition] of Object.entries(manifest.sections)) {
        if (definition.limits.required && definition.pages.includes(scope.key) && !perType.has(type)) {
            errors.push({ code: "required_section_missing", path: scope.path, params: { type } });
        }
    }

    const settingsIn = isRecord(raw.settings) ? raw.settings : {};
    for (const field of scope.settings) {
        const fieldPath = [...scope.path, "settings", field.key];
        const check = checkField(field, settingsIn[field.key], fieldPath, refs, {
            allowedTones: manifest.theme.tones,
            now,
        });
        if (check.errors.length > 0) {
            errors.push(...check.errors);
            composition.settings[field.key] = settingsDefaults([field])[field.key];
        } else {
            composition.settings[field.key] = check.value;
            warnings.push(...check.warnings);
        }
    }
    return composition;
}

function walk(rawInput: unknown, manifest: TemplateManifest, mode: Mode, options: ValidateOptions): ValidationResult {
    const errors: Issue[] = [];
    const warnings: Issue[] = [];
    const refs = emptyRefs();
    const now = options.now ?? Date.now();
    const fail = (issue: Issue): ValidationResult => ({
        ok: false,
        errors: [issue],
        warnings: [],
        document: defaultDesign(manifest),
        refs,
    });

    const input = upgradeDocument(rawInput, manifest);
    if (!isRecord(input) || input.schema !== DESIGN_SCHEMA || !isRecord(input.pages)) {
        return mode === "write"
            ? fail({ code: "invalid_document", path: [] })
            : { ...fail({ code: "invalid_document", path: [] }), errors: [] };
    }
    if (input.template !== manifest.template) {
        if (mode === "write") return fail({ code: "unknown_template", path: ["template"] });
    }
    if (mode === "write" && utf8Length(canonicalJson(input)) > manifest.limits.maxDocumentBytes) {
        return fail({ code: "document_too_large", path: [], params: { max: manifest.limits.maxDocumentBytes } });
    }

    const themeErrors: Issue[] = [];
    const theme = checkTheme(input.theme, manifest.theme, refs, themeErrors);
    errors.push(...themeErrors);

    const pagesIn = input.pages;
    for (const key of Object.keys(pagesIn)) {
        if (!pageDefinitionOf(manifest, key)) errors.push({ code: "unknown_page", path: ["pages", key] });
    }

    const state: WalkState = { manifest, errors, warnings, refs, seenIds: new Set<string>(), now };
    let site: SiteComposition = { zones: {}, settings: {} };
    if (manifest.site) {
        site = walkScope(
            input.site,
            {
                key: SITE_SCOPE,
                path: ["site"],
                zones: manifest.site.zones,
                settings: manifest.site.settings,
                maxSections: manifest.site.maxSections,
                defaultComposition: manifest.site.defaultComposition,
            },
            state,
        );
    } else if (isRecord(input.site) && isRecord(input.site.zones) && Object.keys(input.site.zones).length > 0) {
        errors.push({ code: "unknown_zone", path: ["site", "zones"] });
    }

    const pages: Record<string, PageComposition> = {};
    for (const [pageKey, page] of Object.entries(manifest.pages)) {
        const rawPage = Object.hasOwn(pagesIn, pageKey) ? pagesIn[pageKey] : undefined;
        pages[pageKey] = walkScope(
            rawPage,
            {
                key: pageKey,
                path: ["pages", pageKey],
                zones: page.zones,
                settings: page.settings,
                maxSections: manifest.limits.maxSectionsPerPage,
                defaultComposition: page.defaultComposition,
            },
            state,
        );
    }

    const document: DesignDocument = { schema: DESIGN_SCHEMA, template: manifest.template, theme, site, pages };
    return { ok: errors.length === 0, errors: mode === "write" ? errors : [], warnings, document, refs };
}

/** Synchronous write validation: structure, registry, constraints, settings, text and link rules. */
export function validateDocument(input: unknown, manifest: TemplateManifest, options: ValidateOptions = {}): ValidationResult {
    return walk(input, manifest, "write", options);
}

/**
 * Looks up which referenced ids exist in the shop (and are usable: public collections, image media,
 * live categories). The API implements it with RLS-scoped queries; the editor with what it loaded.
 */
export interface RefResolver {
    media(ids: number[]): Promise<Set<number>>;
    collections(ids: number[]): Promise<Set<number>>;
    categories(ids: number[]): Promise<Set<number>>;
    /**
     * Which link targets exist in the shop, keyed by `refKey` (`category:12`), with whether a
     * shopper can open them. Absent keys are foreign or deleted rows.
     */
    links?(refs: LinkRef[]): Promise<Map<string, { published: boolean }>>;
}

/** Full write validation: {@link validateDocument} plus every tenant reference through `resolver`. */
export async function validateDesign(
    input: unknown,
    manifest: TemplateManifest,
    resolver: RefResolver,
    options: ValidateOptions = {},
): Promise<ValidationResult> {
    const result = validateDocument(input, manifest, options);
    if (result.errors.some((issue) => issue.code === "invalid_document" || issue.code === "document_too_large")) return result;
    const unique = (list: { id: number }[]) => [...new Set(list.map((ref) => ref.id))];
    const linkRefs = [
        ...new Map(result.refs.links.map((ref) => [refKey(ref.kind, ref.id), { kind: ref.kind, id: ref.id }])).values(),
    ];
    const [media, collections, categories, links] = await Promise.all([
        result.refs.media.length ? resolver.media(unique(result.refs.media)) : Promise.resolve(new Set<number>()),
        result.refs.collections.length
            ? resolver.collections(unique(result.refs.collections))
            : Promise.resolve(new Set<number>()),
        result.refs.categories.length ? resolver.categories(unique(result.refs.categories)) : Promise.resolve(new Set<number>()),
        linkRefs.length && resolver.links ? resolver.links(linkRefs) : Promise.resolve(new Map<string, { published: boolean }>()),
    ]);
    const errors = [...result.errors];
    for (const ref of result.refs.media) if (!media.has(ref.id)) errors.push({ code: "media_not_found", path: ref.path });
    for (const ref of result.refs.collections)
        if (!collections.has(ref.id)) errors.push({ code: "collection_not_found", path: ref.path });
    for (const ref of result.refs.categories)
        if (!categories.has(ref.id)) errors.push({ code: "category_not_found", path: ref.path });
    const warnings = [...result.warnings];
    if (resolver.links) {
        for (const ref of result.refs.links) {
            const found = links.get(refKey(ref.kind, ref.id));
            if (!found) errors.push({ code: "link_not_found", path: ref.path, params: { kind: ref.kind } });
            else if (!found.published) warnings.push({ code: "link_unpublished", path: ref.path, params: { kind: ref.kind } });
        }
    }
    return { ...result, ok: errors.length === 0, errors, warnings };
}

/**
 * Read-path normalization: whatever is stored (or sent by an older client), returns a document this
 * template can render. Never throws, never reports errors.
 *
 * It reads no clock: the time only counts live slides for write-time warnings, which this path
 * drops, so a renderer may normalize inside a cached, prerendered page (where reading the clock is
 * an error) and get the same document at any moment.
 */
export function normalizeDesign(input: unknown, manifest: TemplateManifest): DesignDocument {
    return walk(input, manifest, "read", { now: 0 }).document;
}
