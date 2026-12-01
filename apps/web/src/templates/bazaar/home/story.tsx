import Image from "next/image";

import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { bannerTarget } from "../lib/banners";
import type { TitleAttrs } from "../product/product-rail";
import { ChevronForward } from "../ui/layout";
import { buttonClasses } from "../ui/styles";

/** The merchant's image as the API resolved it (published media of this shop). */
export interface StoryImage {
    url: string;
    width: number | null;
    height: number | null;
}

/**
 * A "text + image" story block with a strict layout: on desktop the image fills one half (start or
 * end, the merchant's only layout choice) and the words the other; on phones the image sits on top.
 * Every text is the merchant's plain text (never HTML) and renders as text nodes; a button shows only
 * when it has a label and a valid shop path or http(s) link.
 */
export function Story({
    image,
    alt,
    title,
    body,
    cta,
    link,
    imageEnd,
    surface,
    attrs,
    imageSlot = false,
}: {
    image: StoryImage | null;
    alt: string;
    title: string | null;
    body: string | null;
    cta: string | null;
    link: string | null;
    /** Image on the end side on desktop (default: the start side). */
    imageEnd: boolean;
    /** Tone classes (`toneClasses()`). */
    surface: string;
    /** In-place text markers per field (edit mode). */
    attrs?: { title?: TitleAttrs; body?: TitleAttrs; cta?: TitleAttrs };
    /** Keep the empty image box when there is no image (the editor, where it invites one); else text only. */
    imageSlot?: boolean;
}) {
    const withImage = image !== null || imageSlot;
    const target = bannerTarget(link);
    const button = cta && target ? buttonClasses({ variant: "primary", size: "md", className: "self-start" }) : null;
    return (
        <section
            aria-label={title ?? alt}
            className={cn("grid overflow-hidden rounded-banner", withImage && "lg:grid-cols-2 lg:items-stretch", surface)}
        >
            {withImage ? (
                <div className={cn("relative aspect-[4/3] bg-muted lg:aspect-auto lg:min-h-80", imageEnd && "lg:order-last")}>
                    {image ? (
                        <Image src={image.url} alt={alt} fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
                    ) : null}
                </div>
            ) : null}
            <div className="flex flex-col justify-center gap-3 p-5 lg:p-10">
                {title ? (
                    <h2 className="text-title font-black text-balance lg:text-display" {...attrs?.title}>
                        {title}
                    </h2>
                ) : null}
                {body ? (
                    <p
                        className="text-body leading-7 whitespace-pre-line text-muted-foreground lg:text-title-sm lg:leading-8"
                        {...attrs?.body}
                    >
                        {body}
                    </p>
                ) : null}
                {button && target?.kind === "internal" ? (
                    <ShopLink href={target.href as never} className={button}>
                        <span {...attrs?.cta}>{cta}</span>
                        <ChevronForward className="size-4" />
                    </ShopLink>
                ) : null}
                {button && target?.kind === "external" ? (
                    <a href={target.href} rel="noopener" className={button}>
                        <span {...attrs?.cta}>{cta}</span>
                        <ChevronForward className="size-4" />
                    </a>
                ) : null}
            </div>
        </section>
    );
}
