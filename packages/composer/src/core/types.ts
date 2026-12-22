import type { LinkValue } from "@raayti/links";

/**
 * The Composer's data model: a template's **design** (theme + every composable page) is one JSON
 * document. Pages hold **zones**; a dynamic zone is an ordered, flat list of **section instances**
 * (no nesting); a locked zone is a static area the template renders and the merchant cannot change.
 */

/** A message key the web resolves (`composer.*`); the package never carries copy. */
export type MessageKey = string;

/** The storefront locales a localized text can carry. `fa` is primary, `en` falls back to it. */
export type TextLocale = "fa" | "en";

/** Localized plain text. `fa` is required when the field is required; `en` is optional. */
export interface LocalizedText {
    fa: string;
    en?: string;
}

/** A background tone a section may pick from the theme (never a free colour). */
export type Tone = "default" | "muted" | "accent_soft" | "accent";

/** The two device classes a section can be hidden on. Order is the same on every device. */
export type Device = "mobile" | "desktop";

/** A reference to a tenant media row. */
export interface MediaRef {
    media_id: number;
}

/** A reference to a tenant collection or category. */
export interface EntityRef {
    id: number;
}

/** One banner slide (the `slides` field kind). Mirrors today's `banners` + `banner_translations`. */
export interface Slide {
    id: string;
    image: MediaRef;
    mobile_image?: MediaRef | null;
    /** A structured link (`@raayti/links`); legacy string links are read into one. */
    link: LinkValue | null;
    alt: LocalizedText;
    title?: LocalizedText | null;
    subtitle?: LocalizedText | null;
    cta?: LocalizedText | null;
    /** ISO instant; the slide shows from here (inclusive). */
    starts_at?: string | null;
    /** ISO instant; the slide shows until here (exclusive). */
    ends_at?: string | null;
    /** `false` keeps the slide in the design but never shows it (absent = shown). */
    active?: boolean;
}

/** One promise of an `icon_items` field ("fast delivery", "original goods"). */
export interface IconItem {
    icon: string;
    title: LocalizedText;
    body?: LocalizedText | null;
}

/** A section placed on a page. */
export interface SectionInstance {
    /** 6–24 chars `[A-Za-z0-9_-]`, unique within the design. Client-generated. */
    id: string;
    /** Registered type key, e.g. `bazaar.deals_rail`. */
    type: string;
    /** Schema version of the type when written; normalization migrates older ones. */
    v: number;
    settings: Record<string, unknown>;
    /** Per-device visibility. Absent = visible on both. */
    hidden?: { mobile?: boolean; desktop?: boolean };
}

/** One page's composition: its dynamic zones and its page-level settings. */
export interface PageComposition {
    /** Dynamic zones only; locked zones never appear in the document. */
    zones: Record<string, SectionInstance[]>;
    settings: Record<string, unknown>;
}

/** Neutral ramp flavour of the theme. */
export type NeutralMode = "tinted" | "pure" | "warm";

/** Corner style of the theme (maps onto the template's radius tokens). */
export type CornerStyle = "sharp" | "soft" | "round";

/** How the sign-in page is laid out on wide screens: the form beside a patterned panel, or one centred card. */
export type LoginLayout = "split" | "centered";

/** The curated theme: the only styling surface a merchant has. */
export interface ThemeSettings {
    /** The preset last applied (informational; the values below are the truth). */
    preset: string | null;
    /** The brand accent as `oklch(L% C H)` or `#rrggbb`; the engine derives AA-safe roles from it. */
    brand_color: string;
    neutral: NeutralMode;
    corners: CornerStyle;
    /** A font pairing key from the template's vetted list. */
    fonts: string;
    login_layout: LoginLayout;
    identity: {
        name: string;
        tagline: string;
        logo: MediaRef | null;
        favicon: MediaRef | null;
    };
}

/**
 * The site-wide regions of a design (the footer): sections that render on EVERY page of the shop,
 * edited once. Same shape as a page composition; its zones are the manifest's `site.zones`.
 */
export type SiteComposition = PageComposition;

/**
 * Everything a shop customizes for one template.
 *
 * Schema history: `1` had no `site`; `2` adds it (the site-wide footer). A version-1 document is
 * read as version 2 with the template's default site composition ({@link upgradeDocument}).
 */
export interface DesignDocument {
    schema: 2;
    template: string;
    theme: ThemeSettings;
    /** Site-wide regions shared by every page (the footer). */
    site: SiteComposition;
    pages: Record<string, PageComposition>;
}

/**
 * One merchant content page's body (About, FAQ, a policy, a landing page). Stored on the page's own
 * row, versioned on its own, published on its own; the theme and the site-wide footer come from the
 * design. Its composition is the template's content page (`CONTENT_PAGE`).
 */
export interface PageDocument {
    schema: 1;
    template: string;
    page: PageComposition;
}

/** One validation finding: a stable code, where it is, and optional parameters for the message. */
export interface Issue {
    code: IssueCode;
    path: (string | number)[];
    params?: Record<string, string | number>;
}

/** Every error and warning code the validator produces. */
export type IssueCode =
    | "invalid_document"
    | "unknown_template"
    | "unknown_page"
    | "unknown_zone"
    | "locked_zone"
    | "unknown_section_type"
    | "section_not_allowed_in_zone"
    | "section_not_allowed_on_page"
    | "duplicate_id"
    | "bad_id"
    | "max_per_page"
    | "required_section_missing"
    | "zone_min"
    | "zone_max"
    | "page_max_sections"
    | "document_too_large"
    | "setting_invalid"
    | "text_required"
    | "text_too_long"
    | "text_html"
    | "text_control_chars"
    | "link_invalid"
    | "link_not_found"
    | "link_unpublished"
    | "media_not_found"
    | "collection_not_found"
    | "category_not_found"
    | "slides_max"
    | "schedule_invalid"
    | "theme_invalid"
    | "picker_empty"
    | "slides_below_recommended"
    | "hidden_everywhere"
    | "slides_all_expired"
    | "phone_invalid"
    | "email_invalid"
    | "social_invalid"
    | "seal_invalid"
    | "items_max"
    | "rich_text_invalid"
    | "rich_text_too_long"
    | "faq_too_many"
    | "faq_item_invalid"
    | "page_empty"
    | "placeholder_left"
    | "content_page_in_design"
    | "link_missing";

/** Why a command is not allowed: a message key (`composer.reasons.*`) plus its parameters. */
export interface ConstraintReason {
    key: MessageKey;
    params?: Record<string, string | number>;
}
