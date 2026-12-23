import type { SectionInstance } from "@raayti/composer";
import type { LinkValue } from "@raayti/links";
import { toPersianDigits } from "@raayti/shared/digits";
import { logoUrl, providerBrand, providerName } from "@raayti/shared/provider-logos";
import { Clock, Mail, MapPin, Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import { editable } from "#/composer/runtime/render-zone";
import type { PageContext, SectionRenderer } from "#/composer/runtime/types";

import { BADGE_ICON_NAMES } from "../../home/service-badges";
import type { CategoryNode } from "../../lib/category-tree";
import { cn } from "../../lib/cn";
import { footerColumns, footerContact, footerSeals, footerSocial, socialLayout } from "../../lib/footer";
import { badgeItems, settingText } from "../../lib/home";
import { textFits } from "../../lib/text-fit";
import type { ShopBrand } from "../../shell/brand";
import { FooterAccordion, FooterLinkItem } from "../../shell/footer-parts";
import { TrustBadges } from "../../shell/trust-badges";
import { Expandable } from "../../ui/expandable";
import { FOCUS_RING } from "../../ui/styles";
import { EmptySectionPlaceholder } from "../kit";

/**
 * The footer's blocks (the site-wide `footer` zone): every page of the shop renders them, from the
 * design it already loaded (no request of their own). Each block is ONE element in the footer's
 * wrapping flex row (the section frame is `display: contents`), so its width class decides the
 * pairing: full rows (contact, promises), wide (link columns, about) and narrow (social, seals).
 * In the editor's frame an empty block draws its placeholder so it stays selectable.
 */
export interface FooterShell {
    brand: ShopBrand;
    tree: CategoryNode[];
}

export type FooterContext = PageContext<FooterShell>;
type FooterRenderer = SectionRenderer<Record<string, unknown>, FooterShell>;

interface BlockProps {
    section: SectionInstance;
    settings: Record<string, unknown>;
    context: FooterContext;
}

const FULL = "basis-full";
const WIDE = "basis-full lg:min-w-[50%] lg:flex-[2_1_0%]";
const NARROW = "basis-full lg:min-w-[18rem] lg:flex-[1_1_0%]";

/** Rendered only in edit mode, where the `composer.*` messages are loaded. */
function EmptyNote({ section, reason, className }: { section: SectionInstance; reason: string; className: string }) {
    const t = useTranslations("composer.sections");
    return (
        <div className={className}>
            <EmptySectionPlaceholder
                label={t(`${section.type.replace("bazaar.", "")}.label`)}
                hint={t(`footer.empty.${reason}`)}
            />
        </div>
    );
}

function BlockTitle({ id, children, mark }: { id: string; children: ReactNode; mark?: { "data-cmp-text"?: string } }) {
    return (
        <h2 id={id} className="mb-3 text-title-sm font-bold text-foreground" {...mark}>
            {children}
        </h2>
    );
}

/** Digits in the shop's locale (Persian digits in fa), kept left-to-right. */
const localDigits = (value: string, locale: string) => (locale === "fa" ? toPersianDigits(value) : value);

function ContactBlock({ section, settings, context }: BlockProps) {
    const t = useTranslations("bazaar.shell.footer");
    const contact = footerContact(settings, context.locale);
    if (!contact) return context.edit ? <EmptyNote section={section} reason="contact" className={FULL} /> : null;
    const row = "flex min-h-11 items-center gap-2 text-body-sm text-muted-foreground lg:min-h-0";
    const icon = "size-4 shrink-0 text-accent-ink";
    return (
        <section aria-label={t("contact")} className={FULL}>
            <ul className="flex flex-col divide-y divide-divider rounded-card border border-divider px-3 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-6 lg:gap-y-2 lg:divide-y-0 lg:rounded-none lg:border-0 lg:px-0">
                {contact.phones.length > 0 ? (
                    <li className={row}>
                        <Phone aria-hidden="true" className={icon} />
                        <span>{t("phone")}</span>
                        <span className="flex flex-wrap gap-x-3">
                            {contact.phones.map((phone) => (
                                <a
                                    key={phone.href}
                                    href={phone.href}
                                    dir="ltr"
                                    className={cn("rounded-control font-bold text-foreground hover:text-accent-ink", FOCUS_RING)}
                                >
                                    {localDigits(phone.display, context.locale)}
                                </a>
                            ))}
                        </span>
                    </li>
                ) : null}
                {contact.email ? (
                    <li className={row}>
                        <Mail aria-hidden="true" className={icon} />
                        <span className="sr-only">{t("email")}</span>
                        <a
                            href={contact.email.href}
                            dir="ltr"
                            className={cn("rounded-control font-medium text-foreground hover:text-accent-ink", FOCUS_RING)}
                        >
                            {contact.email.display}
                        </a>
                    </li>
                ) : null}
                {contact.hours ? (
                    <li className={row}>
                        <Clock aria-hidden="true" className={icon} />
                        <span {...editable(context, section.id, "hours")}>{contact.hours}</span>
                    </li>
                ) : null}
                {contact.address ? (
                    <li className={cn(row, "py-2 lg:py-0")}>
                        <MapPin aria-hidden="true" className={icon} />
                        <address className="whitespace-pre-line not-italic">{contact.address}</address>
                    </li>
                ) : null}
            </ul>
        </section>
    );
}

function PromisesBlock({ settings, context }: BlockProps) {
    const t = useTranslations("bazaar.shell.footer");
    const items = badgeItems(settings.items, context.locale, BADGE_ICON_NAMES, 6);
    return (
        <section aria-label={t("promises")} className={cn(FULL, "rounded-card bg-muted px-2 py-5 sm:px-6")}>
            <TrustBadges items={items} layout="fit" />
        </section>
    );
}

function LinksBlock({ section, settings, context }: BlockProps) {
    const t = useTranslations("bazaar.shell.footer");
    const fallbackLabel = (link: LinkValue): string | null => {
        if (link.kind === "deals") return t("deals");
        if (link.kind === "page") return t(`pages.${link.key}`);
        if (link.kind === "search") return link.query;
        return null;
    };
    const columns = footerColumns(settings.columns, {
        locale: context.locale,
        entities: context.refs.links ?? {},
        categories: context.shell.tree,
        fallbackLabel,
    });
    if (columns.length === 0) return context.edit ? <EmptyNote section={section} reason="columns" className={WIDE} /> : null;
    return (
        <div className={WIDE}>
            <div className="lg:hidden">
                <FooterAccordion columns={columns} />
            </div>
            <div className="hidden grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-8 lg:grid">
                {columns.map((column) => (
                    <nav key={column.key} aria-labelledby={`fc-${section.id}-${column.key}`}>
                        <BlockTitle id={`fc-${section.id}-${column.key}`}>{column.title}</BlockTitle>
                        <ul className="flex flex-col gap-2.5">
                            {column.links.map((link) => (
                                <li key={link.key}>
                                    <FooterLinkItem link={link} />
                                </li>
                            ))}
                        </ul>
                    </nav>
                ))}
            </div>
        </div>
    );
}

/** A monochrome brand glyph painted in the text colour (CSS mask over the bundled SVG). */
function MonoLogo({ src, className }: { src: string; className?: string }) {
    const mask = `url("${src}") center / contain no-repeat`;
    return <span aria-hidden="true" className={cn("block bg-current", className)} style={{ mask, WebkitMask: mask }} />;
}

function SocialBlock({ section, settings, context }: BlockProps) {
    const t = useTranslations("bazaar.shell.footer");
    const profiles = footerSocial(settings.links);
    if (profiles.length === 0) return context.edit ? <EmptyNote section={section} reason="social" className={NARROW} /> : null;
    const title = settingText(settings.title, context.locale) ?? t("followUs");
    const headingId = `fs-${section.id}`;
    return (
        <section
            aria-labelledby={headingId}
            className={cn(NARROW, "lg:min-w-(--social-row)")}
            style={socialLayout(profiles.length) as CSSProperties}
        >
            <BlockTitle id={headingId} mark={editable(context, section.id, "title")}>
                {title}
            </BlockTitle>
            <ul className="grid grid-cols-[repeat(var(--social-cols),2.75rem)] gap-2 lg:flex lg:flex-nowrap lg:gap-1.5">
                {profiles.map((profile) => {
                    const brand = providerBrand(profile.network);
                    const name = providerName(profile.network, context.locale) ?? profile.network;
                    return (
                        <li key={profile.network}>
                            <a
                                href={profile.url}
                                target="_blank"
                                rel="noopener me"
                                aria-label={t("socialOn", { network: name })}
                                title={name}
                                className={cn(
                                    "grid size-11 place-items-center rounded-full border border-divider text-muted-foreground transition-colors hover:border-accent hover:text-accent-ink lg:size-9",
                                    FOCUS_RING,
                                )}
                            >
                                {brand?.logo ? <MonoLogo src={logoUrl(brand.logo)} className="size-5 lg:size-4" /> : null}
                            </a>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/** Three lines: an about text this short shows whole instead of folding its last few words. */
const ABOUT_WHOLE_REM = 5.25;

function AboutBlock({ section, settings, context }: BlockProps) {
    const t = useTranslations("bazaar.shell.footer");
    const brand = context.shell.brand;
    const body = settingText(settings.body, context.locale) ?? brand.tagline;
    if (!body) return context.edit ? <EmptyNote section={section} reason="about" className={WIDE} /> : null;
    const title = settingText(settings.title, context.locale) ?? t("aboutOf", { name: brand.name });
    const headingId = `fa-${section.id}`;
    return (
        <section aria-labelledby={headingId} className={WIDE}>
            <BlockTitle id={headingId} mark={editable(context, section.id, "title")}>
                {title}
            </BlockTitle>
            <Expandable
                moreLabel={t("readMore")}
                lessLabel={t("readLess")}
                collapsedHeight="4.75rem"
                fits={textFits(body, ABOUT_WHOLE_REM)}
            >
                <p
                    className="text-body leading-7 whitespace-pre-line text-muted-foreground"
                    {...editable(context, section.id, "body")}
                >
                    {body}
                </p>
            </Expandable>
        </section>
    );
}

/** Seal tiles: a fixed box, so the lazily loaded artwork never shifts the layout. */
const SEAL_TILE = 80;

function SealsBlock({ section, settings, context }: BlockProps) {
    const t = useTranslations("bazaar.shell.footer");
    const seals = footerSeals(settings.seals);
    if (seals.length === 0) return context.edit ? <EmptyNote section={section} reason="seals" className={NARROW} /> : null;
    return (
        <section aria-label={t("seals")} className={NARROW}>
            <ul className="flex flex-wrap justify-center gap-2 lg:justify-end">
                {seals.map((seal) => {
                    const brand = providerBrand(seal.provider);
                    const name = providerName(seal.provider, context.locale) ?? seal.provider;
                    return (
                        <li key={seal.provider}>
                            {/* Plain link, never `noreferrer`: eNamad and Ecunion answer their verification page only for the shop's origin. */}
                            <a
                                href={seal.href}
                                target="_blank"
                                rel="noopener nofollow"
                                referrerPolicy="origin"
                                aria-label={t("verifySeal", { name })}
                                title={name}
                                className={cn(
                                    "flex size-26 items-center justify-center rounded-card border border-divider bg-background transition-colors hover:border-border-strong",
                                    FOCUS_RING,
                                )}
                            >
                                {brand?.logo ? (
                                    <Image
                                        src={logoUrl(brand.logo)}
                                        alt=""
                                        width={SEAL_TILE}
                                        height={SEAL_TILE}
                                        loading="lazy"
                                        className="size-20 object-contain"
                                    />
                                ) : (
                                    <span className="text-caption font-bold text-muted-foreground">{name}</span>
                                )}
                            </a>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

const block =
    (Block: (props: BlockProps) => ReactNode): FooterRenderer["Component"] =>
    ({ section, settings, context }) => <Block section={section} settings={settings} context={context} />;

export const FOOTER_RENDERERS: Record<string, FooterRenderer> = {
    "bazaar.footer_contact": { Component: block(ContactBlock) },
    "bazaar.footer_promises": { Component: block(PromisesBlock) },
    "bazaar.footer_links": { Component: block(LinksBlock) },
    "bazaar.footer_social": { Component: block(SocialBlock) },
    "bazaar.footer_about": { Component: block(AboutBlock) },
    "bazaar.footer_seals": { Component: block(SealsBlock) },
};
