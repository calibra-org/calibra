import { CheckoutResultSkeleton } from "#/components/ui/skeletons";

/** Streaming fallback for the failed-payment page (it reads the gateway's return query and the order). */
export default function Loading() {
    return <CheckoutResultSkeleton />;
}
