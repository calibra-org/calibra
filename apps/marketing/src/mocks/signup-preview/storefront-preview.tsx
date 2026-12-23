import type { PreviewBanner, PreviewKind, PreviewProduct } from "#/content/shop-kinds";
import { ChevronEnd, Lock, Menu, Package, Search, ShoppingCart, Sparkles } from "#/icons";

import type { PreviewStrings } from "./preview-strings";

interface StorefrontPreviewProps {
    strings: PreviewStrings;
    /** The shop's name as typed so far, or the placeholder name. */
    name: string;
    /** The shop's address, `bahar.raayti.com`. */
    host: string;
    /** What the shelves show; the whole kind is one pack, so a change swaps every photo together. */
    kind: PreviewKind;
    /** Off: the shop opens with empty shelves, and the preview says so. */
    samples: boolean;
}

/** A product photo on its white stage, or the storefront's empty stage. */
function Photo({ src }: { src: string | undefined }) {
    return (
        <span className="sp-photo">
            {src ? (
                // oxlint-disable-next-line nextjs/no-img-element -- 320px files of 2 to 10 KB, drawn at about that size; the optimizer would only add a request
                <img src={src} alt="" width={320} height={320} decoding="async" />
            ) : (
                <Package strokeWidth={1.25} />
            )}
        </span>
    );
}

function Product({ product, currency }: { product: PreviewProduct | undefined; currency: string }) {
    if (!product) {
        return (
            <div className="sp-card">
                <Photo src={undefined} />
                <span className="sp-line" />
                <span className="sp-line sp-line-short" />
            </div>
        );
    }
    return (
        <div className="sp-card">
            <Photo src={product.photo} />
            <span className="sp-name">{product.name}</span>
            <span className="sp-was">
                {product.was ? (
                    <>
                        <del>{product.was}</del>
                        <b>{product.off}</b>
                    </>
                ) : null}
            </span>
            <span className="sp-price">
                {product.price} <small>{currency}</small>
            </span>
        </div>
    );
}

/** A banner's art with the storefront's own overlay: a scrim from the start edge, the words, the button. */
function Banner({ banner, cta }: { banner: PreviewBanner; cta?: string }) {
    return (
        <div className="sp-banner" data-slot={banner.slot}>
            {/* oxlint-disable-next-line nextjs/no-img-element -- files cut to the width the window draws them at; the optimizer would only add a request */}
            <img src={banner.art} alt="" decoding="async" />
            <span className="sp-words">
                <strong>{banner.title}</strong>
                {banner.subtitle ? <span>{banner.subtitle}</span> : null}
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

/**
 * The shop being made, beside the sign-up's questions: a browser window on its home page, drawn like
 * the storefront's default template (`apps/web/src/templates/bazaar`: header, category row, hero, promo
 * tiles, the newest rail, the wide pair) at desktop scale. The banners and the products are the ones the
 * shop is really seeded with (`unpublished_design.ts` in the API lays the same page out), so what it
 * shows is what opens. Without samples it is the template's own empty home.
 *
 * One tree for every width: `signup-preview.css` sizes it from the window's own width (container
 * units), so the building screen's larger window is the same page, only bigger, and under 480px the
 * window folds to a phone's page. Decorative: hidden from assistive technology and inert.
 */
export function StorefrontPreview({ strings, name, host, kind, samples }: StorefrontPreviewProps) {
    const products: (PreviewProduct | undefined)[] = samples ? kind.products : Array.from({ length: 6 }, () => undefined);
    const banners = samples ? kind.banners : [];
    const slot = (key: PreviewBanner["slot"]) => banners.filter((banner) => banner.slot === key);
    const heroes = slot("hero");
    const [hero] = heroes;
    /** Remounts what the kind fills, so its fade plays on each change. */
    const pack = samples ? kind.key : "empty";
    return (
        <div className="sp" data-testid="shop-preview" data-kind={pack} aria-hidden="true" inert>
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
                    <span className="sp-tile">{Array.from(name)[0]}</span>
                    <span className="sp-shop">{name}</span>
                    <span className="sp-search">
                        <Search />
                        {strings.search}
                    </span>
                    <span className="sp-login">{strings.signIn}</span>
                    <ShoppingCart className="sp-cart" />
                </div>
                <div className="sp-nav">
                    <span className="sp-menu">
                        <Menu />
                        {strings.categories}
                    </span>
                    <span key={pack} className="sp-cats sp-in">
                        <span>{strings.deals}</span>
                        {samples ? kind.categories.map((category) => <span key={category}>{category}</span>) : null}
                    </span>
                </div>
                <div key={pack} className="sp-body sp-in">
                    {hero ? (
                        <div className="sp-hero">
                            <Banner banner={hero} cta={strings.bannerCta} />
                            <span className="sp-pager">
                                {heroes.map((banner) => (
                                    <i key={banner.art} />
                                ))}
                            </span>
                        </div>
                    ) : (
                        <div className="sp-pitch">
                            <strong>{name}</strong>
                            <span>{strings.promise}</span>
                            <em>
                                {strings.cta}
                                <ChevronEnd />
                            </em>
                        </div>
                    )}
                    {samples ? (
                        <div className="sp-tiles">
                            {slot("tile").map((banner) => (
                                <Banner key={banner.art} banner={banner} />
                            ))}
                        </div>
                    ) : null}
                    <div className="sp-title">
                        <strong>
                            <Sparkles />
                            {strings.newest}
                        </strong>
                        <span>
                            {strings.seeAll}
                            <ChevronEnd />
                        </span>
                    </div>
                    <div className="sp-rail">
                        {products.map((product, index) => (
                            <Product key={product?.photo ?? index} product={product} currency={strings.currency} />
                        ))}
                    </div>
                    {samples ? (
                        <div className="sp-pair">
                            {slot("pair").map((banner) => (
                                <Banner key={banner.art} banner={banner} cta={strings.bannerCta} />
                            ))}
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
