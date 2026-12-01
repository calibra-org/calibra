import { CheckoutResultSkeleton } from "#/components/ui/skeletons";

/** Streaming fallback for the order confirmation (it reads the gateway's return query and the order). */
export default function Loading() {
    return <CheckoutResultSkeleton />;
}
