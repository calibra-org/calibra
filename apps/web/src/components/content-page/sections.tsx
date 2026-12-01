import type { FaqItem, LocalizedText, SectionInstance } from "@calibra/composer";
import { coerceLink, type LinkEntities, resolveHref } from "@calibra/links";
import { cn } from "@calibra/shared";
import { useTranslations } from "next-intl";
import Image from "next/image";
import type { ReactNode } from "react";

import type { ResolvedRefs } from "#/composer/runtime/types";
import { richDocFor, richToc } from "#/lib/content/rich-model";
import { RichText } from "#/lib/content/rich-text";
import { formatDate } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

/**
 * The default template's content page sections (docs/pages.md §7.3), pure Tailwind: the page
 * heading, formatted text, questions and answers (a native `<details>`: no Base UI in this tree),
 * the image-and-text story, the text block and the spacer. Every other type is skipped, the contact
 * section included: the default template has no footer settings to read contact details from. This
 * keeps a page made on the bazaar template readable after the shop moves to the default one.
 */

export interface ContentPageShell {
    locale: string;
    refs: ResolvedRefs;
    title: LocalizedText;
    publishedAt: string | null;
}

const text = (value: unknown, locale: string): string | null => {
    const localized = value as LocalizedText | null | undefined;
    const picked = locale === "en" ? localized?.en || localized?.fa : localized?.fa;
    return picked?.trim() ? picked : null;
};

const hrefOf = (raw: unknown, links: LinkEntities): string | null => {
    const result = coerceLink(raw);
    return result.ok ? resolveHref(result.link, { template: "default", entities: links }) : null;
};

function Heading({ section, shell }: { section: SectionInstance; shell: ContentPageShell }) {
    const t = useTranslations("ContentPage");
    const s = section.settings;
    const title = text(s.title, shell.locale) ?? text(shell.title, shell.locale) ?? "";
    const intro = text(s.intro, shell.locale);
    const updated = s.show_updated === true ? formatDate(shell.publishedAt, shell.locale) : "";
    return (
        <header className={cn("flex flex-col gap-2", s.align === "center" && "items-center text-center")}>
            <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">{title}</h1>
            {intro ? <p className="max-w-[72ch] leading-8 whitespace-pre-line text-muted-foreground">{intro}</p> : null}
            {updated ? <p className="text-sm text-muted-foreground">{t("updated", { date: updated })}</p> : null}
        </header>
    );
}

function Rich({ section, shell }: { section: SectionInstance; shell: ContentPageShell }) {
    const t = useTranslations("ContentPage");
    const picked = richDocFor(section.settings.body, shell.locale);
    if (!picked) return null;
    const prefix = `${section.id}-`;
    const toc = section.settings.toc === true ? richToc(picked.doc, prefix) : [];
    return (
        <div className="flex flex-col gap-5" lang={picked.fallback ? "fa" : undefined} dir={picked.fallback ? "rtl" : undefined}>
            {toc.length > 0 ? (
                <nav aria-label={t("toc")} className="max-w-[72ch] rounded-xl border border-border p-4">
                    <p className="mb-2 text-sm font-bold text-muted-foreground">{t("toc")}</p>
                    <ol className="flex flex-col gap-1">
                        {toc.map((entry) => (
                            <li key={entry.id}>
                                <a href={`#${entry.id}`} className="text-accent-ink hover:underline">
                                    {entry.text}
                                </a>
                            </li>
                        ))}
                    </ol>
                </nav>
            ) : null}
            <RichText
                doc={picked.doc}
                anchorPrefix={prefix}
                hrefOf={(link) => hrefOf(link, shell.refs.links)}
                renderLink={({ href, children, key }) => (
                    <Link key={key} href={href}>
                        {children}
                    </Link>
                )}
                classes={{ root: cn("rich-text", section.settings.width === "full" && "max-w-none") }}
            />
        </div>
    );
}

function Faq({ section, shell }: { section: SectionInstance; shell: ContentPageShell }) {
    const items = (Array.isArray(section.settings.items) ? (section.settings.items as FaqItem[]) : []).flatMap((item) => {
        const q = text(item.q, shell.locale);
        const a = text(item.a, shell.locale);
        return q && a ? [{ id: item.id, q, a }] : [];
    });
    if (items.length === 0) return null;
    const title = text(section.settings.title, shell.locale);
    return (
        <section className="flex max-w-[72ch] flex-col gap-3">
            {title ? <h2 className="text-xl font-bold text-foreground">{title}</h2> : null}
            <div className="divide-y divide-border rounded-xl border border-border">
                {items.map((item, index) => (
                    <details key={item.id} open={index === 0 && section.settings.open_first === true} className="group px-4">
                        <summary className="cursor-pointer list-none py-3 font-bold text-foreground marker:hidden">
                            {item.q}
                        </summary>
                        <p className="pb-4 leading-8 whitespace-pre-line text-muted-foreground">{item.a}</p>
                    </details>
                ))}
            </div>
        </section>
    );
}

function TextBlock({ section, shell, withImage }: { section: SectionInstance; shell: ContentPageShell; withImage: boolean }) {
    const s = section.settings;
    const title = text(s.title, shell.locale);
    const body = text(s.body, shell.locale);
    const cta = text(s.cta, shell.locale);
    const href = hrefOf(s.link, shell.refs.links);
    const mediaId = (s.image as { media_id?: number } | null | undefined)?.media_id;
    const image = withImage && mediaId ? (shell.refs.media[String(mediaId)] ?? null) : null;
    if (!title && !body && !image) return null;
    return (
        <section className={cn("grid items-center gap-6 rounded-xl bg-muted p-5", image && "md:grid-cols-2")}>
            {image ? (
                <div className="relative aspect-[4/3] overflow-hidden rounded-lg">
                    <Image
                        src={image.url}
                        alt={title ?? ""}
                        fill
                        sizes="(min-width: 768px) 50vw, 100vw"
                        className="object-cover"
                    />
                </div>
            ) : null}
            <div className="flex flex-col gap-3">
                {title ? <h2 className="text-xl font-bold text-foreground">{title}</h2> : null}
                {body ? <p className="leading-8 whitespace-pre-line text-muted-foreground">{body}</p> : null}
                {href && cta ? (
                    <Link
                        href={href}
                        className="self-start rounded-lg bg-accent px-4 py-2 font-bold text-accent-foreground hover:bg-accent-hover"
                    >
                        {cta}
                    </Link>
                ) : null}
            </div>
        </section>
    );
}

function Spacer({ section }: { section: SectionInstance }) {
    const size = section.settings.size;
    return (
        <div aria-hidden="true" className={cn("flex items-center", size === "sm" ? "h-4" : size === "lg" ? "h-16" : "h-10")}>
            {section.settings.line === true ? <hr className="w-full border-border" /> : null}
        </div>
    );
}

const RENDERERS: Record<string, (props: { section: SectionInstance; shell: ContentPageShell }) => ReactNode> = {
    "bazaar.page_heading": Heading,
    "bazaar.rich_text": Rich,
    "bazaar.faq": Faq,
    "bazaar.story": (props) => <TextBlock {...props} withImage />,
    "bazaar.cat_text": (props) => <TextBlock {...props} withImage={false} />,
    "bazaar.spacer": ({ section }) => <Spacer section={section} />,
};

/** The page's sections in order (hidden-everywhere ones and types this template does not render skipped). */
export function ContentSections({ sections, shell }: { sections: SectionInstance[]; shell: ContentPageShell }) {
    return (
        <div className="flex flex-col gap-8">
            {sections.map((section) => {
                const Section = RENDERERS[section.type];
                if (!Section || (section.hidden?.mobile && section.hidden?.desktop)) return null;
                return (
                    <div
                        key={section.id}
                        className={cn(section.hidden?.mobile && "max-lg:hidden", section.hidden?.desktop && "lg:hidden")}
                    >
                        <Section section={section} shell={shell} />
                    </div>
                );
            })}
        </div>
    );
}
