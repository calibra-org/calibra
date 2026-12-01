import type { FaqItem, SectionInstance } from "@calibra/composer";
import { sectionWidth } from "@calibra/composer/bazaar";
import { providerName } from "@calibra/shared/provider-logos";
import { Clock, ExternalLink, Mail, MapPin, Phone, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import type { ReactNode } from "react";

import { editable } from "#/composer/runtime/render-zone";
import { richDocFor, richToc } from "#/lib/content/rich-model";
import { RichText, type RichTextClasses } from "#/lib/content/rich-text";
import { getRegions } from "#/lib/data";
import { formatDate, localDigits } from "#/lib/format";

import { cn } from "../../lib/cn";
import { addressLines } from "../../lib/content-page";
import { Accordion } from "../../ui/accordion";
import { ShopLink } from "../../ui/link";
import { FOCUS_RING } from "../../ui/styles";
import { BANNER_RENDERERS } from "../banners/sections";
import { HOME_RENDERERS } from "../home/sections";
import { EmptySectionPlaceholder } from "../kit";
import { sectionHref } from "../links";
import { LISTING_RENDERERS } from "../listing/sections";
import { localText } from "../product/blocks";

import type { ContentContext, ContentRenderer } from "./context";

/**
 * The bazaar content page's own sections (docs/pages.md §4.3, §7.3): the page heading, formatted
 * text (with an optional table of contents), questions and answers, the shop's contact details and
 * a spacer. Long text reads like a good article: a reading column, a 2× line height, real
 * headings with anchors, lists with localized markers. Every look a merchant can flip without new
 * data (alignment, spacer size, text width) is CSS keyed on a `data-setting-*` attribute, so the
 * Composer canvas previews it with an attribute patch and no server render; texts are marked
 * editable in place.
 */

interface Props {
    section: SectionInstance;
    settings: Record<string, unknown>;
    context: ContentContext;
}

const name = (section: SectionInstance) => section.type.replace(/^bazaar\./, "");

/** Edit mode only (`composer.*` messages are loaded there): an empty section stays visible and selectable. */
function Empty({ section }: { section: SectionInstance }) {
    const t = useTranslations("composer.sections");
    return <EmptySectionPlaceholder label={t(`${name(section)}.label`)} hint={t(`${name(section)}.hints.empty`)} />;
}

const empty = (props: Props): ReactNode => (props.context.edit ? <Empty section={props.section} /> : null);

/** Digits in the page's language. */
const digits = (value: string, locale: string) => localDigits(value, locale);

function PageHeading({ section, settings, context }: Props) {
    const t = useTranslations("bazaar.pages");
    const own = localText(settings.title, context.locale);
    const title = own ?? localText(context.shell.page.title, context.locale) ?? "";
    const intro = localText(settings.intro, context.locale);
    const align = settings.align === "center" ? "center" : "start";
    const updated = settings.show_updated === true ? formatDate(context.shell.page.publishedAt, context.locale) : "";
    return (
        <header
            data-setting-align={align}
            className="group/heading flex flex-col gap-2 pt-1 data-[setting-align=center]:items-center data-[setting-align=center]:text-center lg:gap-3 lg:pt-2"
        >
            <h1 className="text-headline font-black text-foreground lg:text-display" {...editable(context, section.id, "title")}>
                {title}
            </h1>
            {intro || context.edit ? (
                <p
                    className="max-w-[44rem] text-body leading-7 whitespace-pre-line text-muted-foreground lg:text-title-sm lg:leading-8"
                    {...editable(context, section.id, "intro")}
                >
                    {intro}
                </p>
            ) : null}
            {updated ? <p className="text-body-sm text-muted-foreground">{t("updated", { date: updated })}</p> : null}
        </header>
    );
}

/** The prose recipe: a 2× line height, generous heading rhythm, accent markers and links. */
function proseClasses(locale: string): RichTextClasses {
    return {
        root: "text-body leading-8 text-foreground lg:text-title-sm lg:leading-9",
        h2: "mt-9 mb-3 scroll-mt-[calc(var(--sticky-top)+1rem)] text-title font-black text-foreground first:mt-0 lg:text-headline",
        h3: "mt-7 mb-2 scroll-mt-[calc(var(--sticky-top)+1rem)] text-title-sm font-bold text-foreground first:mt-0 lg:text-title",
        p: "mb-4 last:mb-0",
        quote: "my-6 rounded-e-card border-s-4 border-accent bg-muted px-4 py-3 text-muted-foreground",
        ul: "mb-4 list-disc space-y-1.5 ps-6 marker:text-accent-ink",
        ol: cn(
            "mb-4 space-y-1.5 ps-6 marker:font-bold marker:text-accent-ink",
            locale === "fa" ? "list-[persian]" : "list-decimal",
        ),
        li: "ps-1",
        hr: "my-8 border-0 border-t border-divider",
        link: cn("rounded-control font-medium text-accent-ink underline underline-offset-4 hover:no-underline", FOCUS_RING),
    };
}

function Toc({ entries, label }: { entries: { id: string; text: string }[]; label: string }) {
    return (
        <nav
            aria-label={label}
            className="rounded-card border border-divider bg-surface p-4 lg:sticky lg:top-[calc(var(--sticky-top)+1rem)]"
        >
            <p className="mb-2 text-body-sm font-bold text-muted-foreground">{label}</p>
            <ol className="flex flex-col gap-1 text-body">
                {entries.map((entry) => (
                    <li key={entry.id}>
                        <a
                            href={`#${entry.id}`}
                            className={cn(
                                "block rounded-control px-2 py-1.5 text-foreground transition-colors hover:bg-muted hover:text-accent-ink",
                                FOCUS_RING,
                            )}
                        >
                            {entry.text}
                        </a>
                    </li>
                ))}
            </ol>
        </nav>
    );
}

function RichTextSection(props: Props) {
    const { section, settings, context } = props;
    const t = useTranslations("bazaar.pages");
    const found = richDocFor(settings.body, context.locale);
    /**
     * In the editor an empty text still renders its (empty) editable root, holding the placeholder:
     * clicking it starts writing in place.
     */
    if (!found && !context.edit) return null;
    const picked = found ?? {
        doc: { v: 1 as const, blocks: [] },
        locale: context.locale === "en" ? "en" : "fa",
        fallback: false,
    };
    const prefix = `${section.id}-`;
    const toc = settings.toc === true ? richToc(picked.doc, prefix) : [];
    const body = (
        <RichText
            doc={picked.doc}
            anchorPrefix={prefix}
            hrefOf={(link) => sectionHref(link, context.refs)}
            renderLink={({ href, className, children, key }) => (
                <ShopLink key={key} href={href} className={className}>
                    {children}
                </ShopLink>
            )}
            classes={proseClasses(picked.locale)}
            editKey={context.edit ? `${section.id}:body` : undefined}
            docLocale={found ? picked.locale : ""}
            empty={context.edit ? <Empty section={section} /> : null}
        />
    );
    return (
        <div>
            <div
                data-setting-width={sectionWidth(settings) === "full" ? "full" : "contained"}
                lang={picked.fallback ? "fa" : undefined}
                dir={picked.fallback ? "rtl" : undefined}
                className={cn(
                    "me-auto w-full data-[setting-width=contained]:max-w-[46rem]",
                    toc.length > 0 &&
                        "data-[setting-width=contained]:max-w-[64rem] lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-10",
                )}
            >
                {toc.length > 0 ? (
                    <div className="mb-6 lg:mb-0">
                        <Toc entries={toc} label={t("toc")} />
                    </div>
                ) : null}
                <article className="min-w-0">{body}</article>
            </div>
        </div>
    );
}

function FaqSection(props: Props) {
    const { section, settings, context } = props;
    const t = useTranslations("bazaar.pages");
    const items = (Array.isArray(settings.items) ? (settings.items as FaqItem[]) : []).flatMap((item) => {
        const q = localText(item.q, context.locale);
        const a = localText(item.a, context.locale);
        return q && a ? [{ id: item.id, q, a }] : [];
    });
    if (items.length === 0) return empty(props);
    const title = localText(settings.title, context.locale);
    const headingId = `faq-${section.id}`;
    return (
        <section
            aria-labelledby={title ? headingId : undefined}
            aria-label={title ? undefined : t("faq")}
            className="me-auto w-full max-w-[46rem]"
        >
            {title || context.edit ? (
                <h2
                    id={headingId}
                    className="mb-2 text-title font-black text-foreground lg:text-headline"
                    {...editable(context, section.id, "title")}
                >
                    {title}
                </h2>
            ) : null}
            <div className="rounded-card border border-divider bg-surface px-4">
                <Accordion
                    headingLevel={title ? 3 : 2}
                    defaultValue={settings.open_first === true && items[0] ? [items[0].id] : []}
                    items={items.map((item) => ({
                        value: item.id,
                        title: item.q,
                        content: (
                            <p className="text-body leading-8 whitespace-pre-line text-muted-foreground lg:text-title-sm lg:leading-8">
                                {item.a}
                            </p>
                        ),
                    }))}
                />
            </div>
        </section>
    );
}

function ContactRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
    return (
        <li className="flex items-start gap-3 py-3">
            <span
                aria-hidden="true"
                className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink"
            >
                {icon}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-body-sm text-muted-foreground">{label}</span>
                <span className="text-body font-medium text-foreground">{children}</span>
            </span>
        </li>
    );
}

const linkClass = cn("rounded-control hover:text-accent-ink", FOCUS_RING);

function ContactDetails(props: Props & { regions: { code: string; name: string }[] }) {
    const { section, settings, context, regions } = props;
    const t = useTranslations("bazaar.pages.contact");
    const { site, businessAddress } = context.shell.page;
    const locale = context.locale;
    const contact = site.contact;
    const show = (key: string) => settings[key] !== false;
    const regionName = (code: string) => regions.find((region) => region.code === code)?.name ?? null;
    const address = show("show_address") ? addressLines(businessAddress, locale, regionName) : null;
    const phones = show("show_phones") ? (contact?.phones ?? []) : [];
    const email = show("show_email") ? (contact?.email ?? null) : null;
    const hours = show("show_hours") ? (contact?.hours ?? null) : null;
    const social = show("show_social") ? site.social : [];
    const note = localText(settings.note, locale);
    const mapHref = sectionHref(settings.map_link, context.refs);
    const mapId = (settings.map_image as { media_id?: number } | null | undefined)?.media_id;
    const map = mapId ? (context.refs.media[String(mapId)] ?? null) : null;
    const rows = phones.length + (email ? 1 : 0) + (hours ? 1 : 0) + (address ? 1 : 0) + (social.length > 0 ? 1 : 0);
    if (rows === 0 && !note && !map) return empty(props);
    const title = localText(settings.title, locale) ?? t("title");
    const headingId = `contact-${section.id}`;
    return (
        <section
            aria-labelledby={headingId}
            className={cn(
                "grid gap-4 lg:gap-6",
                map || mapHref ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : "me-auto w-full max-w-[46rem]",
            )}
        >
            <div className="rounded-card border border-divider bg-surface p-4 lg:p-6">
                <h2
                    id={headingId}
                    className="text-title font-black text-foreground lg:text-headline"
                    {...editable(context, section.id, "title")}
                >
                    {title}
                </h2>
                <ul className="mt-2 divide-y divide-divider">
                    {phones.length > 0 ? (
                        <ContactRow icon={<Phone className="size-4" />} label={t("phone")}>
                            <span className="flex flex-wrap gap-x-4">
                                {phones.map((phone) => (
                                    <a key={phone.href} href={phone.href} dir="ltr" className={linkClass}>
                                        {digits(phone.display, locale)}
                                    </a>
                                ))}
                            </span>
                        </ContactRow>
                    ) : null}
                    {email ? (
                        <ContactRow icon={<Mail className="size-4" />} label={t("email")}>
                            <a href={email.href} dir="ltr" className={linkClass}>
                                {email.display}
                            </a>
                        </ContactRow>
                    ) : null}
                    {hours ? (
                        <ContactRow icon={<Clock className="size-4" />} label={t("hours")}>
                            <span className="whitespace-pre-line">{hours}</span>
                        </ContactRow>
                    ) : null}
                    {address ? (
                        <ContactRow icon={<MapPin className="size-4" />} label={t("address")}>
                            <address className="not-italic">
                                {address.lines.map((line) => (
                                    <span key={line} className="block">
                                        {line}
                                    </span>
                                ))}
                                {address.postcode ? (
                                    <span className="mt-1 block text-body-sm text-muted-foreground">
                                        {t("postcode")} <bdi dir="ltr">{digits(address.postcode, locale)}</bdi>
                                    </span>
                                ) : null}
                            </address>
                        </ContactRow>
                    ) : null}
                    {social.length > 0 ? (
                        <ContactRow icon={<Share2 className="size-4" />} label={t("social")}>
                            <span className="flex flex-wrap gap-x-4 gap-y-1">
                                {social.map((profile) => (
                                    <a
                                        key={profile.network}
                                        href={profile.url}
                                        target="_blank"
                                        rel="noopener me"
                                        className={linkClass}
                                    >
                                        {providerName(profile.network, locale) ?? profile.network}
                                    </a>
                                ))}
                            </span>
                        </ContactRow>
                    ) : null}
                </ul>
                {note || context.edit ? (
                    <p
                        className="mt-4 rounded-tile bg-muted px-4 py-3 text-body leading-7 whitespace-pre-line text-muted-foreground"
                        {...editable(context, section.id, "note")}
                    >
                        {note}
                    </p>
                ) : null}
            </div>
            {map || mapHref ? (
                <div className="flex flex-col gap-3">
                    {map ? (
                        <div className="relative aspect-[2/1] overflow-hidden rounded-card bg-muted">
                            <Image
                                src={map.url}
                                alt={t("map")}
                                fill
                                sizes="(min-width: 1024px) 640px, 100vw"
                                className="object-cover"
                            />
                        </div>
                    ) : null}
                    {mapHref ? (
                        <a
                            href={mapHref}
                            target="_blank"
                            rel="noopener"
                            className={cn(
                                "inline-flex min-h-11 items-center gap-2 self-start rounded-control border border-divider px-4 text-body font-medium text-foreground hover:border-accent hover:text-accent-ink",
                                FOCUS_RING,
                            )}
                        >
                            <ExternalLink aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                            {t("openMap")}
                        </a>
                    ) : null}
                </div>
            ) : null}
        </section>
    );
}

function Spacer({ settings }: Props) {
    const size = settings.size === "sm" || settings.size === "lg" ? settings.size : "md";
    return (
        <div
            aria-hidden="true"
            data-setting-size={size}
            className="flex items-center data-[setting-size=lg]:h-16 data-[setting-size=md]:h-10 data-[setting-size=sm]:h-4"
        >
            {settings.line === true ? <hr className="w-full border-0 border-t border-divider" /> : null}
        </div>
    );
}

const render =
    (Section: (props: Props) => ReactNode): ContentRenderer["Component"] =>
    ({ section, settings, context }) => <Section section={section} settings={settings} context={context} />;

/**
 * Every section a content page renders: its own five, plus the reused ones taken from the home,
 * banner and category-listing registries (`cat_text` reads no category context: only its own
 * settings, the locale and the refs). `registry.test.ts` holds this map to the content page's `main`
 * zone, one entry per line.
 */
export const CONTENT_RENDERERS: Record<string, ContentRenderer> = {
    "bazaar.page_heading": { Component: render(PageHeading) },
    "bazaar.rich_text": { Component: render(RichTextSection) },
    "bazaar.faq": { Component: render(FaqSection) },
    "bazaar.contact_details": {
        /** The provinces (cached per shop), to name the General settings address's province code. */
        load: async () => (await getRegions()).map((region) => ({ code: region.code, name: region.name })),
        Component: ({ section, settings, context, data }) => (
            <ContactDetails
                section={section}
                settings={settings}
                context={context}
                regions={(data as { code: string; name: string }[] | undefined) ?? []}
            />
        ),
    },
    "bazaar.spacer": { Component: render(Spacer) },
    "bazaar.image_banner": { ...BANNER_RENDERERS["bazaar.image_banner"]! },
    "bazaar.story": { ...HOME_RENDERERS["bazaar.story"]! },
    "bazaar.cat_text": { ...(LISTING_RENDERERS["bazaar.cat_text"] as unknown as ContentRenderer) },
    "bazaar.collection_rail": { ...HOME_RENDERERS["bazaar.collection_rail"]! },
    "bazaar.category_rail": { ...HOME_RENDERERS["bazaar.category_rail"]! },
    "bazaar.category_spotlight": { ...HOME_RENDERERS["bazaar.category_spotlight"]! },
    "bazaar.service_badges": { ...HOME_RENDERERS["bazaar.service_badges"]! },
    "bazaar.trust_strip": { ...HOME_RENDERERS["bazaar.trust_strip"]! },
    "bazaar.brands": { ...HOME_RENDERERS["bazaar.brands"]! },
    "bazaar.deals_rail": { ...HOME_RENDERERS["bazaar.deals_rail"]! },
    "bazaar.newest_rail": { ...HOME_RENDERERS["bazaar.newest_rail"]! },
    "bazaar.best_sellers": { ...HOME_RENDERERS["bazaar.best_sellers"]! },
    "bazaar.top_rated": { ...HOME_RENDERERS["bazaar.top_rated"]! },
};
