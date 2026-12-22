import type { PreviewKind, PreviewProduct } from "#/content/shop-kinds";
import { ChevronEnd, Lock, Menu, Package, Search, ShoppingCart } from "#/icons";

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

/**
 * The shop being made, beside the sign-up's questions: a browser window on its home page, drawn like
 * the storefront's default template (`apps/web/src/templates/bazaar`: header, category row, the
 * generated brand banner, the newest rail, the category tiles) in the accent every new shop starts
 * with. The products are the ones the shop is really seeded with, so what it shows is what opens.
 *
 * One tree for every width: `signup-preview.css` sizes it from the window's own width (container
 * units), so the building screen's larger window is the same page, only bigger, and under 480px the
 * window folds to the header and three products. Decorative: hidden from assistive technology and inert.
 */
export function StorefrontPreview({ strings, name, host, kind, samples }: StorefrontPreviewProps) {
    const products = samples ? kind.products : [];
    const [first, second, third, fourth] = products;
    /** Remounts what the kind fills, so its fade plays on each change. */
    const pack = samples ? kind.key : "empty";
    const categories = samples ? kind.categories : [];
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
                        {categories.map((category) => (
                            <span key={category}>{category}</span>
                        ))}
                    </span>
                </div>
                <div className="sp-hero">
                    <div className="sp-pitch">
                        <strong>{name}</strong>
                        <span>{strings.promise}</span>
                        <em>
                            {strings.cta}
                            <ChevronEnd />
                        </em>
                    </div>
                    <div key={pack} className="sp-stages sp-in">
                        <Photo src={first?.photo} />
                        <Photo src={second?.photo} />
                        <Photo src={third?.photo} />
                    </div>
                </div>
                <div className="sp-title">
                    <strong>{strings.newest}</strong>
                    <span>
                        {strings.seeAll}
                        <ChevronEnd />
                    </span>
                </div>
                <div key={pack} className="sp-rail sp-in">
                    <Product product={first} currency={strings.currency} />
                    <Product product={second} currency={strings.currency} />
                    <Product product={third} currency={strings.currency} />
                    <Product product={fourth} currency={strings.currency} />
                </div>
                {categories.length > 0 ? (
                    <>
                        <div className="sp-title">
                            <strong>{strings.byCategory}</strong>
                        </div>
                        <div key={`${pack}-categories`} className="sp-tiles sp-in">
                            {categories.map((category, index) => (
                                <div key={category} className="sp-cat">
                                    <strong>{category}</strong>
                                    <Photo src={products[index * 2 + 1]?.photo} />
                                    <Photo src={products[index * 2]?.photo} />
                                </div>
                            ))}
                        </div>
                    </>
                ) : null}
            </div>
        </div>
    );
}
