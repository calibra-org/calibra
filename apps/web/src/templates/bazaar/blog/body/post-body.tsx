import type { PostDocument } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { ResolvedRefs } from "#/composer/runtime/types";
import type { CardProduct } from "#/lib/client/card-product";
import { PostBody, type PostProducts } from "#/lib/content/post-body";

import { sectionHref } from "../../composer/links";
import { ShopLink } from "../../ui/link";
import { postProseClasses } from "../prose";

import {
    PostButton,
    PostCallout,
    PostCode,
    PostEmbed,
    PostFigure,
    PostGallery,
    PostInlineToc,
    PostProductCard,
    PostProductShelf,
} from "./blocks";

/**
 * A post body on the bazaar template: the shared walker (`lib/content/post-body.ts`) with the
 * bazaar's prose recipe and block renderers. Links resolve through the post's refs to the target's
 * current localized URL (`sectionHref`); a link to a target that is not live renders as text.
 * `products` is what the page loader read from the catalog (`getPostProducts`). `intro` (the picks
 * summary) lands after the lede.
 */
export function BazaarPostBody({
    doc,
    refs,
    products,
    locale,
    eagerImage,
    intro,
    anchorPrefix = "",
}: {
    doc: PostDocument;
    refs: ResolvedRefs;
    products: PostProducts<CardProduct>;
    /** The language the shown document is written in. */
    locale: string;
    /** `false` under a cover: the cover keeps the priority, the body loads no image eagerly. */
    eagerImage: boolean;
    intro?: ReactNode;
    anchorPrefix?: string;
}) {
    const t = useTranslations("bazaar.blog.body");
    return (
        <PostBody<CardProduct>
            doc={doc}
            refs={refs}
            products={products}
            locale={locale}
            eagerImage={eagerImage}
            intro={intro}
            classes={postProseClasses(locale)}
            anchorPrefix={anchorPrefix}
            tableLabel={t("table")}
            anchorLabel={(heading) => t("anchor", { heading })}
            hrefOf={(link) => sectionHref(link, refs)}
            renderLink={({ href, external, className, children, key }) =>
                external ? (
                    <a key={key} href={href} target="_blank" rel="nofollow noopener" className={className}>
                        {children}
                    </a>
                ) : (
                    <ShopLink key={key} href={href} className={className}>
                        {children}
                    </ShopLink>
                )
            }
            renderImage={({ image, key }) => <PostFigure key={key} image={image} />}
            renderCallout={({ tone, title, children, key }) => (
                <PostCallout key={key} tone={tone} title={title}>
                    {children}
                </PostCallout>
            )}
            renderCode={({ language, text, key }) => <PostCode key={key} language={language} text={text} />}
            renderEmbed={({ provider, src, pageUrl, caption, key }) => (
                <PostEmbed key={key} provider={provider} src={src} pageUrl={pageUrl} caption={caption} />
            )}
            renderGallery={({ items, layout, columns, key }) => (
                <PostGallery key={key} items={items} layout={layout} columns={columns} />
            )}
            renderProductCard={({ product, layout, note, pick, key }) => (
                <PostProductCard key={key} product={product} layout={layout} note={note} pick={pick} />
            )}
            renderProductGrid={({ products: list, title, collection, key }) => (
                <PostProductShelf key={key} products={list} title={title} collection={collection} />
            )}
            renderButton={({ label, href, external, variant, align, key }) => (
                <PostButton key={key} label={label} href={href} external={external} variant={variant} align={align} />
            )}
            renderToc={({ entries, title, key }) => <PostInlineToc key={key} entries={entries} title={title} />}
        />
    );
}
