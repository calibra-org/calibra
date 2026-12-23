import { MessageSquareOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, Suspense } from "react";

import type { ProductDetail } from "#/lib/data";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { ViewerReviewForm } from "../pdp/review-form";
import { PdpViewerHole } from "../pdp/viewer-hole";
import { ProductImage } from "../product/product-image";
import { ShellHide } from "../shell/shell-hide";
import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { Container } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

export interface ProductReviewData {
    productId: number;
    name: string;
    href: string;
    image: string | null;
    allowed: boolean;
}

/**
 * The full-page review form (`/product/[slug]/review`) — what "write a review" opens on phones
 * (desktop uses a dialog on the product page): the product being reviewed, then the form. The
 * bottom nav steps aside so the keyboard and the submit button have the screen. The page is cached;
 * the shopper's name and email for the form stream in through the viewer hole. It needs only the
 * product, which the route reads first, so it has no loading state.
 */
export function ProductReviewView({ data }: { data: ProductReviewData }) {
    return (
        <ReviewPageFrame
            data={data}
            form={
                <>
                    <ViewerReviewForm productId={data.productId} doneHref={data.href} />
                    <Suspense fallback={null}>
                        <PdpViewerHole productId={data.productId} votes={false} />
                    </Suspense>
                </>
            }
        />
    );
}

/** What the page needs of the product. */
export function productReviewData(product: ProductDetail): ProductReviewData {
    return {
        productId: product.id,
        name: product.name ?? "",
        href: routes.product.generate({ slug: product.slug ?? String(product.id) }),
        image: product.images?.[0]?.url ?? productImageSrc(product),
        allowed: product.reviews_allowed,
    };
}

function ReviewPageFrame({ data, form }: { data: ProductReviewData; form: ReactNode }) {
    const t = useTranslations("reviews");
    const tp = useTranslations("bazaar.pdp");
    return (
        <Container as="section" className="max-w-2xl py-4 lg:py-8">
            <ShellHide parts={["bottom-nav"]} />
            <h1 className="mb-4 text-title font-bold text-foreground">{t("write")}</h1>
            <ShopLink
                href={data.href}
                className={cn("mb-5 flex items-center gap-3 rounded-tile border border-divider p-3 hover:bg-muted", FOCUS_RING)}
            >
                <span className="relative size-16 shrink-0 overflow-hidden rounded-card bg-surface">
                    <ProductImage src={data.image} alt={data.name} sizes="64px" />
                </span>
                <span className="line-clamp-2 text-body font-medium text-foreground">
                    <bdi>{data.name}</bdi>
                </span>
            </ShopLink>
            {data.allowed ? (
                form
            ) : (
                <EmptyState
                    compact
                    icon={MessageSquareOff}
                    title={t("disabled")}
                    action={
                        <ButtonLink href={data.href} variant="outline">
                            {tp("backToProduct")}
                        </ButtonLink>
                    }
                />
            )}
        </Container>
    );
}
