import type { ReactNode } from "react";

import { Container, Separator } from "../ui/layout";

/**
 * The product page's boxes with nothing in them: the page and its loading state fill the same frame,
 * so every column, gap and band sits on the same pixels in both. The phone order and the three
 * desktop columns are described on `ProductView`.
 */
export function ProductFrame({
    crumbs,
    gallery,
    info,
    buyBox,
    details,
    aside,
    rails,
}: {
    crumbs: ReactNode;
    gallery: ReactNode;
    info: ReactNode;
    buyBox: ReactNode;
    details: ReactNode;
    /** The mini buy box's column beside the details (desktop). */
    aside?: ReactNode;
    rails: ReactNode;
}) {
    return (
        <Container as="section" className="pb-28 lg:pb-12">
            {crumbs}
            <div className="grid gap-4 lg:grid-cols-12 lg:gap-6 xl:gap-8">
                <div className="min-w-0 lg:col-span-5">
                    <div className="lg:sticky lg:top-[calc(var(--sticky-top)+1rem)]">{gallery}</div>
                </div>
                <div className="flex min-w-0 flex-col gap-5 lg:col-span-4">{info}</div>
                <div className="hidden lg:col-span-3 lg:block">{buyBox}</div>
            </div>

            <Separator variant="band" className="mt-6" />

            <div className="lg:mt-10 lg:grid lg:grid-cols-12 lg:gap-8">
                <div className="flex min-w-0 flex-col gap-2 lg:col-span-9">{details}</div>
                {aside}
            </div>

            <div className="flex flex-col gap-6 lg:mt-10 lg:gap-10">{rails}</div>
        </Container>
    );
}

/** The breadcrumb row's padding. */
export const PDP_CRUMBS = "py-3 lg:py-4";

/** The desktop buy box: its card, and the price's row (see `PurchasePrice` there). */
export const BUY_BOX = "flex flex-col gap-4 rounded-tile border border-divider bg-surface p-4 xl:p-5";
export const BUY_BOX_STICKY = "sticky top-[calc(var(--sticky-top)+1rem)]";
export const BUY_BOX_ROWS = "flex flex-col divide-y divide-divider border-y border-divider first:border-t-0";
/**
 * Tall enough for a sale's two rows, the price centred in it: choosing a colour that is (or is not)
 * discounted never moves the button under it.
 */
export const BUY_BOX_PRICE = "min-h-13 justify-center";

/** The phone's services card (stock, warranty, delivery). */
export const SERVICES_CARD = "flex flex-col gap-1 rounded-tile border border-divider px-4 pt-3 lg:hidden";
export const SERVICES_ROWS = "flex flex-col divide-y divide-divider";

/** The gallery: the phone's full-bleed carousel, the desktop's action rail + stage + thumbnails. */
export const GALLERY = {
    root: "flex flex-col gap-3",
    phone: "relative -mx-4 lg:hidden",
    slide: "min-w-0 shrink-0 grow-0 basis-full px-4",
    slideTile: "relative block aspect-square w-full overflow-hidden rounded-tile bg-surface",
    slideImage: "object-contain p-[4%] mix-blend-multiply",
    dots: "mt-2 flex justify-center gap-1",
    dot: "h-1.5 rounded-pill transition-all duration-250",
    dotOn: "w-4 bg-accent",
    dotOff: "w-1.5 bg-border-strong",
    counter:
        "absolute start-7 bottom-3 inline-flex h-7 items-center gap-1.5 rounded-pill bg-toast/80 px-2.5 text-caption font-bold text-toast-foreground tabular-nums",
    desktop: "hidden gap-3 lg:flex",
    actions: "flex shrink-0 flex-col gap-1",
    column: "flex min-w-0 flex-1 flex-col gap-3",
    stage: "relative block aspect-square w-full overflow-hidden rounded-tile bg-surface",
    stageImage: "object-contain p-[5%] mix-blend-multiply",
    thumbs: "flex gap-2",
    thumb: "relative block size-18 overflow-hidden rounded-card border bg-surface",
} as const;

/** `sizes` of the first image, the same in the loading state so the browser fetches one file. */
export const GALLERY_SIZES = { phone: "100vw", desktop: "(min-width: 1280px) 34vw, 40vw" } as const;

/** How many thumbnails the desktop strip shows before the "+N" tile. */
export const GALLERY_THUMBS = 5;
