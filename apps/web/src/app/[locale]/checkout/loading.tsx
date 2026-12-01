import { CheckoutSkeleton } from "#/components/ui/skeletons";

/** Streaming fallback for the checkout (cart, addresses and payment methods are live), in its final geometry. */
export default function Loading() {
    return <CheckoutSkeleton />;
}
