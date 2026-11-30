import { useTranslations } from "next-intl";
import { Suspense } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { DeliverTo } from "./deliver-to";
import { getShellDeliverTo } from "./load-shell";

type Variant = "chip" | "line";

/** The shopper's deliver-to control: reads the deliver-to cookie and the address book, so it renders per request. */
async function DeliverToLive({ variant, className }: { variant: Variant; className?: string }) {
    const data = await getShellDeliverTo();
    return <DeliverTo data={data} variant={variant} className={className} />;
}

/**
 * What the cached shell shows until the shopper's own choice streams in: the same box as the control
 * ("choose an address"), not a button yet, so nothing shifts and nothing can be tapped half-loaded.
 */
function DeliverToPlaceholder({ variant, className }: { variant: Variant; className?: string }) {
    const t = useTranslations("delivery");
    return (
        <span
            aria-hidden="true"
            className={cn(
                "inline-flex min-w-0 items-center gap-1.5 rounded-control text-body-sm text-muted-foreground",
                variant === "chip" ? "h-8 px-2" : "h-7 w-full",
                className,
            )}
        >
            <span className="size-4 shrink-0 rounded-pill bg-muted" />
            <span className="truncate">{t("chooseAddress")}</span>
        </span>
    );
}

/**
 * The header's "deliver to …" as a hole of the cached shell (docs/performance.md §3.6): the header
 * itself is public and cached per shop, this part is the shopper's and streams in after it.
 */
export function DeliverToHole({ variant = "chip", className }: { variant?: Variant; className?: string }) {
    return (
        <Suspense fallback={<DeliverToPlaceholder variant={variant} className={className} />}>
            <DeliverToLive variant={variant} className={className} />
        </Suspense>
    );
}
