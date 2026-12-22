/**
 * The room of a header's count («۲۰۴ سفارش») while it loads: `sample` is the same sentence with
 * stand-in digits, unseen under the shimmer, so the line has its final width and baseline.
 */
export function SubtitleLoading({ label, sample }: { label: string; sample: string }) {
    return (
        <span>
            <span className="sr-only">{label}</span>
            <span aria-hidden="true" className="skeleton-shimmer rounded-md text-transparent">
                {sample}
            </span>
        </span>
    );
}
