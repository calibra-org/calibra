import { ProductGridSkeleton } from "#/components/product/product-card";
import { Skeleton } from "#/components/ui/misc";

/** Streaming fallback for shop pages without their own: a title and a grid of card silhouettes. */
export default function Loading() {
    return (
        <div className="space-y-6" aria-busy="true">
            <Skeleton className="h-8 w-56" />
            <ProductGridSkeleton count={8} />
        </div>
    );
}
