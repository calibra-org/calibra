import type { IconItem, LocalizedText, SectionInstance, Tone } from "@raayti/composer";
import {
    Award,
    BadgeCheck,
    Clock,
    CreditCard,
    Gift,
    Headset,
    Leaf,
    type LucideIcon,
    Package,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Truck,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { cache, type ReactNode } from "react";

import { editable } from "#/composer/runtime/render-zone";
import type { PageContext } from "#/composer/runtime/types";
import { cardRail } from "#/lib/page-models/catalog";
import { pathSegment } from "#/lib/url-segment";
import { cn } from "#/templates/bazaar/lib/cn";

import { ProductRail } from "../../product/product-rail";
import { TrustBadges } from "../../shell/trust-badges";
import { EmptySectionPlaceholder } from "../kit";

/**
 * Blocks the product page and the listing page share (both owned by the product + listing
 * builder): merchant text, badges, a chosen collection's rail, the trust promises, the tone
 * classes, and the edit-mode placeholder.
 */

/** A merchant's localized text for the visitor's locale (`en` falls back to `fa`); empty → `null`. */
export function localText(value: unknown, locale: string): string | null {
    const text = value as LocalizedText | null | undefined;
    if (!text) return null;
    const picked = locale === "en" ? text.en || text.fa : text.fa;
    return picked?.trim() ? picked : null;
}

/** The section backgrounds a merchant may pick (`accent` is not offered on these pages). */
export const TONE_CLASSES: Record<Tone, string> = {
    default: "",
    muted: "rounded-card bg-muted p-4 lg:p-5",
    accent_soft: "rounded-card bg-accent-soft p-4 lg:p-5",
    accent: "rounded-card bg-accent p-4 text-accent-foreground lg:p-5",
};

export const toneClass = (tone: unknown): string => TONE_CLASSES[(tone as Tone) ?? "default"] ?? "";

/** The glyph per curated badge icon (`PDP_BADGE_ICONS` in the manifest); an unknown name gets the check. */
const BADGE_ICONS: Record<string, LucideIcon> = {
    Truck,
    ShieldCheck,
    BadgeCheck,
    RotateCcw,
    Headset,
    CreditCard,
    Gift,
    Clock,
    Package,
    Award,
    Leaf,
    Sparkles,
};

/**
 * Edit mode only: what an empty block draws so the merchant can still see and select it. Rendered
 * only inside the editor's frame, where the `composer.*` copy is loaded.
 */
export function EditPlaceholder({ name, hint }: { name: string; hint?: "empty" | "noData" }) {
    const t = useTranslations("composer.sections");
    const common = name.startsWith("cat_") ? "cat_common" : "pdp_common";
    const hintKey = hint === "noData" ? `${common}.no_data` : `${name}.hints.empty`;
    return <EmptySectionPlaceholder label={t(`${name}.label`)} hint={hint ? t(hintKey) : undefined} />;
}

/** `null` for shoppers, the placeholder in the editor's frame. */
export function emptyBlock(context: Pick<PageContext, "edit">, name: string, hint: "empty" | "noData" = "empty"): ReactNode {
    return context.edit ? <EditPlaceholder name={name} hint={hint} /> : null;
}

/** The section type without the template prefix (`bazaar.pdp_note` → `pdp_note`). */
export const sectionName = (section: SectionInstance) => section.type.replace(/^bazaar\./, "");

/** A merchant-written heading, marked editable in place. */
export function BlockHeading({
    context,
    section,
    title,
    className,
}: {
    context: PageContext;
    section: SectionInstance;
    title: string;
    className?: string;
}) {
    return (
        <h2
            {...editable(context, section.id, "title")}
            className={cn("text-title-sm font-bold text-foreground lg:text-title", className)}
        >
            {title}
        </h2>
    );
}

/** Up to four promises: icon + a line + an optional detail, in a row on desktop and a grid on phones. */
export function BadgesBlock({
    context,
    section,
    title,
    items,
}: {
    context: PageContext;
    section: SectionInstance;
    title: string | null;
    items: readonly IconItem[];
}) {
    const tone = section.settings.tone;
    return (
        <section aria-label={title ?? undefined} className={cn("flex flex-col gap-3", toneClass(tone))}>
            {title ? <BlockHeading context={context} section={section} title={title} /> : null}
            <ul
                className={cn(
                    "grid grid-cols-2 gap-3",
                    items.length >= 3 && "lg:grid-cols-4",
                    items.length === 3 && "lg:grid-cols-3",
                )}
            >
                {items.map((item, index) => {
                    const Icon = BADGE_ICONS[item.icon] ?? BadgeCheck;
                    const line = localText(item.title, context.locale);
                    const body = localText(item.body, context.locale);
                    if (!line) return null;
                    return (
                        // oxlint-disable-next-line react/no-array-index-key -- badges have no id of their own; their order is the merchant's and fixed for one render
                        <li key={index} className="flex items-start gap-3">
                            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
                                <Icon aria-hidden="true" strokeWidth={1.6} className="size-5" />
                            </span>
                            <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="text-body-sm font-bold text-foreground">{line}</span>
                                {body ? <span className="text-body-sm text-muted-foreground">{body}</span> : null}
                            </span>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/** A heading + a paragraph (newlines kept) + an optional link, all plain text. */
export function TextBlock({
    context,
    section,
    title,
    body,
    action,
}: {
    context: PageContext;
    section: SectionInstance;
    title: string | null;
    body: string | null;
    action?: ReactNode;
}) {
    return (
        <section aria-label={title ?? undefined} className={cn("flex flex-col gap-2", toneClass(section.settings.tone))}>
            {title ? <BlockHeading context={context} section={section} title={title} className="text-title-sm" /> : null}
            {body ? (
                <p
                    {...editable(context, section.id, "body")}
                    className="text-body leading-7 whitespace-pre-line text-muted-foreground"
                >
                    {body}
                </p>
            ) : null}
            {action}
        </section>
    );
}

/** The shop's trust promises (the footer's row) under an optional heading. */
export function TrustBlock({ context, section, title }: { context: PageContext; section: SectionInstance; title: string }) {
    return (
        <section aria-label={title} className={cn("flex flex-col gap-4", toneClass(section.settings.tone))}>
            <BlockHeading context={context} section={section} title={title} />
            <TrustBadges />
        </section>
    );
}

/** A chosen collection's products (request-memoized per slug + size). */
export const collectionProducts = cache((slug: string, limit: number) => cardRail({ collection: slug, limit }));

/** What a collection block loaded: its public face and products, or nothing when unset / gone. */
export interface CollectionBlockData {
    collection: { slug: string; title: string } | null;
    products: Awaited<ReturnType<typeof cardRail>>;
}

/** Loads a collection block from the design's resolved refs (`null` when unset, private or deleted). */
export async function loadCollectionBlock(context: PageContext, settings: Record<string, unknown>): Promise<CollectionBlockData> {
    const ref = settings.collection as { id: number } | null | undefined;
    const collection = ref ? context.refs.collections[String(ref.id)] : undefined;
    if (!collection) return { collection: null, products: [] };
    const count = typeof settings.count === "number" ? settings.count : 12;
    return { collection, products: await collectionProducts(collection.slug, count) };
}

/** A collection block: the merchant's heading (else the collection's title) over its products. */
export function CollectionRail({
    context,
    section,
    data,
    variant = "boxed",
}: {
    context: PageContext;
    section: SectionInstance;
    data: CollectionBlockData;
    variant?: "plain" | "boxed";
}) {
    if (!data.collection) return emptyBlock(context, sectionName(section));
    if (data.products.length === 0) return emptyBlock(context, sectionName(section), "noData");
    const title = localText(section.settings.title, context.locale) ?? data.collection.title;
    return (
        <ProductRail
            title={title}
            icon={Sparkles}
            products={data.products}
            href={`/collections/${pathSegment(data.collection.slug)}`}
            variant={variant}
        />
    );
}

/**
 * How many leading sections of a zone can render in the first HTML: those whose renderer loads
 * nothing (their data came with the page), up to the first one that fetches (it streams).
 */
export function leadingWithoutLoad(sections: readonly SectionInstance[], renderers: Record<string, { load?: unknown }>): number {
    const index = sections.findIndex((section) => renderers[section.type]?.load !== undefined);
    return index === -1 ? sections.length : index;
}
