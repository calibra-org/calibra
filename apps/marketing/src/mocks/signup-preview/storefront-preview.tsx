import { type CSSProperties, Fragment, useEffect, useState } from "react";

import type { PreviewKind } from "#/content/shop-kinds";
import {
    Award,
    BadgePercent,
    ChevronDown,
    ChevronEnd,
    Flame,
    Heart,
    LayoutGrid,
    Lock,
    MapPin,
    Menu,
    Package,
    Pause,
    Percent,
    Search,
    ShoppingCart,
    Sparkles,
    Tags,
    UserRound,
} from "#/icons";

import type { PreviewStrings } from "./preview-strings";
import { shopArt } from "./shop-art";

interface StorefrontPreviewProps {
    strings: PreviewStrings;
    /** The shop's name as typed so far, or the placeholder name. */
    name: string;
    /** The shop's address, `bahar.raayti.com`. */
    host: string;
    /** The kind whose sample shop the window wears. */
    kind: PreviewKind;
    /** Off: the shop opens with empty shelves, and the preview says so. */
    samples: boolean;
}

/** The storefront's round shortcuts, in its order (`home/sections.tsx`). */
const SHORTCUTS = [
    ["shortDeals", BadgePercent],
    ["bestSellers", Flame],
    ["shortNewest", Sparkles],
    ["featured", Award],
    ["shortCategories", LayoutGrid],
    ["brands", Tags],
    ["orders", Package],
    ["lists", Heart],
] as const;

/** The longest a change waits for its pictures; on a slower line they arrive after the shelves. */
const PATIENCE_MS = 900;

/** The place of an item in the wave a change runs through the page. */
const turn = (index: number) => ({ "--i": index }) as CSSProperties;

/** The pictures a change shows first: those above the fold of the window. */
export function firstPictures(kind: PreviewKind): string[] {
    return [
        shopArt(kind.key, "hero"),
        ...kind.deals.map((_, index) => shopArt(kind.key, `deal-${index + 1}`)),
        ...kind.tiles.map((_, index) => shopArt(kind.key, `tile-${index + 1}`)),
    ];
}

/** `kind`, once its first pictures are decoded, so the page changes in one move and never through blanks. */
function useDressed(kind: PreviewKind): PreviewKind {
    const [worn, setWorn] = useState(kind);
    useEffect(() => {
        if (kind === worn) return;
        let live = true;
        const pictures = firstPictures(kind).map((src) => {
            const image = new Image();
            image.src = src;
            return image.decode().catch(() => undefined);
        });
        const patience = new Promise((resolve) => window.setTimeout(resolve, PATIENCE_MS));
        void Promise.race([Promise.all(pictures), patience]).then(() => {
            if (live) setWorn(kind);
        });
        return () => {
            live = false;
        };
    }, [kind, worn]);
    return worn;
}

/** A picture that dissolves into the next one: the one before stays under it until it has. */
function Picture({ src, lazy }: { src: string; lazy?: boolean }) {
    const [layers, setLayers] = useState<{ now: string; before?: string }>({ now: src });
    if (layers.now !== src) setLayers({ now: src, before: layers.now });
    return (
        <span className="sp-pic" data-moved={layers.before ? "" : undefined}>
            {[layers.before, layers.now].map((layer) =>
                layer ? (
                    // oxlint-disable-next-line nextjs/no-img-element -- files cut to about twice the size the window draws them at; the optimizer would only add a request
                    <img key={layer} src={layer} alt="" decoding="async" loading={lazy ? "lazy" : undefined} />
                ) : null,
            )}
        </span>
    );
}

/** A banner's art with the storefront's own overlay: a scrim from the start edge, the words, the button. */
function Banner({
    art,
    title,
    subtitle,
    cta,
    index = 0,
}: Record<"art" | "title", string> & { subtitle?: string; cta?: string; index?: number }) {
    return (
        <div className="sp-banner" style={turn(index)}>
            <Picture src={art} />
            <span key={title} className="sp-words sp-in">
                <strong>{title}</strong>
                {subtitle ? <span>{subtitle}</span> : null}
                {cta ? (
                    <em>
                        {cta}
                        <ChevronEnd />
                    </em>
                ) : null}
            </span>
        </div>
    );
}

function DealsRail({ kind, strings }: { kind: PreviewKind; strings: PreviewStrings }) {
    return (
        <div className="sp-deals">
            <div className="sp-deals-side">
                <BadgePercent />
                <strong>{strings.deals}</strong>
                <span className="sp-clock" dir="ltr">
                    {strings.clock.map((part, index) => (
                        <Fragment key={part}>
                            {index > 0 ? ":" : null}
                            <b>{part}</b>
                        </Fragment>
                    ))}
                </span>
                <em>
                    {strings.seeAll}
                    <ChevronEnd />
                </em>
            </div>
            <div className="sp-deals-row">
                {kind.deals.map((deal, index) => (
                    <div key={index} className="sp-card" style={turn(index)}>
                        <Picture src={shopArt(kind.key, `deal-${index + 1}`)} />
                        <div key={deal.name} className="sp-in">
                            <span className="sp-name">{deal.name}</span>
                            <span className="sp-price">
                                {deal.price} <small>{strings.currency}</small>
                            </span>
                            <span className="sp-was">
                                <del>{deal.was}</del>
                                <b>{deal.off}</b>
                            </span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

function Offers({ kind, strings }: { kind: PreviewKind; strings: PreviewStrings }) {
    return (
        <div className="sp-offers">
            {kind.offers.map((offer, card) => (
                <div key={card}>
                    <strong key={offer.title} className="sp-in">
                        {offer.title}
                    </strong>
                    <div className="sp-offer">
                        {offer.off.map((off, index) => (
                            <span key={index} style={turn(card + index)}>
                                <Picture lazy src={shopArt(kind.key, `offer-${card + 1}-${index + 1}`)} />
                                {off ? <b>{off}</b> : null}
                            </span>
                        ))}
                    </div>
                    <em>
                        {strings.offersCta}
                        <ChevronEnd />
                    </em>
                </div>
            ))}
        </div>
    );
}

/** Without samples: the template's own hero, the shop's name on its colour. */
function Pitch({ name, strings }: { name: string; strings: PreviewStrings }) {
    return (
        <div className="sp-pitch sp-in">
            <strong>{name}</strong>
            <span>{strings.promise}</span>
            <em>
                {strings.cta}
                <ChevronEnd />
            </em>
        </div>
    );
}

/**
 * The shop being made, beside the sign-up's questions: a browser window on its home page, drawn like the
 * storefront's default template (`apps/web/src/templates/bazaar`) at desktop scale: the header with the
 * delivery address, the hero, the discount strip, the shortcuts, the deals rail, the category tiles and
 * offers. Each kind wears its own sample shop: that shop's colours, banners, products and prices, read off
 * the real storefront (`signup-shops.json`). A change dissolves the pictures in a short wave while the
 * colours turn (`signup-preview.css`). Without samples it is the template's own empty home.
 *
 * One tree for every width: the stylesheet sizes it from the window's own width (container units), so
 * the building screen's larger window is the same page, only bigger, and under 480px the window folds to
 * a phone's page. Decorative: hidden from assistive technology and inert.
 */
export function StorefrontPreview({ strings, name, host, kind: wanted, samples }: StorefrontPreviewProps) {
    const kind = useDressed(wanted);
    const { accent, ink, from, to, soft, wash } = kind.colors;
    const colors = {
        "--sp-accent": accent,
        "--sp-ink": ink,
        "--sp-from": from,
        "--sp-to": to,
        "--sp-soft": soft,
        "--sp-wash": wash,
    } as CSSProperties;
    const mark = <span className="sp-mark">{Array.from(name)[0]}</span>;
    return (
        <div
            className="sp"
            data-testid="shop-preview"
            data-kind={samples ? kind.key : "empty"}
            style={colors}
            aria-hidden="true"
            inert
        >
            <div className="sp-bar">
                <span className="sp-dots">
                    <i />
                    <i />
                    <i />
                </span>
                <span className="sp-url">
                    <Lock strokeWidth={2.25} />
                    <bdi dir="ltr" lang="en">
                        {host}
                    </bdi>
                </span>
            </div>
            <div className="sp-page">
                <div className="sp-head">
                    {mark}
                    <span className="sp-shop">{name}</span>
                    <span className="sp-search">
                        <Search />
                        <span>{strings.search}</span>
                        <span className="sp-inside">
                            {strings.searchIn}
                            {mark}
                            <span className="sp-shop">{name}</span>
                        </span>
                    </span>
                    <span className="sp-login">
                        <UserRound />
                        {strings.signIn}
                    </span>
                    <ShoppingCart className="sp-cart" />
                    <span className="sp-city">
                        <MapPin />
                        {strings.city}
                    </span>
                </div>
                <div className="sp-nav">
                    <span className="sp-menu">
                        <Menu />
                        {strings.categories}
                    </span>
                    <span>
                        <Percent />
                        {strings.deals}
                    </span>
                    {samples
                        ? kind.categories.map((category, index) => (
                              <span key={category} className="sp-in" style={turn(index)}>
                                  {category}
                              </span>
                          ))
                        : null}
                    <span className="sp-place">
                        <MapPin />
                        {strings.address}
                        <ChevronDown />
                    </span>
                </div>
                <div className="sp-body">
                    {samples ? (
                        <div className="sp-hero">
                            <Banner art={shopArt(kind.key, "hero")} {...kind.hero} cta={strings.bannerCta} />
                            <span className="sp-pager">
                                <Pause />
                                <span>
                                    <i />
                                    <i />
                                    <i />
                                </span>
                            </span>
                        </div>
                    ) : (
                        <Pitch name={name} strings={strings} />
                    )}
                    {samples ? (
                        <div className="sp-strip">
                            <BadgePercent />
                            <strong key={kind.key} className="sp-in">
                                {kind.onSale}
                            </strong>
                            <em>
                                {strings.stripCta}
                                <ChevronEnd />
                            </em>
                        </div>
                    ) : null}
                    <div className="sp-shortcuts">
                        {SHORTCUTS.map(([key, Icon]) => (
                            <span key={key}>
                                <Icon strokeWidth={1.7} />
                                {strings[key]}
                            </span>
                        ))}
                    </div>
                    {samples ? (
                        <>
                            <DealsRail kind={kind} strings={strings} />
                            <div className="sp-tiles">
                                {kind.tiles.map((title, index) => (
                                    <Banner
                                        key={index}
                                        index={index}
                                        art={shopArt(kind.key, `tile-${index + 1}`)}
                                        title={title}
                                    />
                                ))}
                            </div>
                            <Offers kind={kind} strings={strings} />
                            <div className="sp-pair">
                                {kind.pair.map((title, index) => (
                                    <Banner
                                        key={index}
                                        art={shopArt(kind.key, `pair-${index + 1}`)}
                                        title={title}
                                        cta={strings.bannerCta}
                                    />
                                ))}
                            </div>
                        </>
                    ) : (
                        <div className="sp-empty">
                            {Array.from({ length: 6 }, (_, index) => (
                                <span key={index}>
                                    <Package strokeWidth={1.25} />
                                    <i />
                                    <i />
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
