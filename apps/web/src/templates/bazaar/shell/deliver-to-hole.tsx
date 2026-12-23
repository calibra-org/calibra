import { ChevronDown, MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { Suspense } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { LabelSkeleton } from "../ui/feedback";

import { DeliverTo } from "./deliver-to";
import { deliverToClasses, type DeliverToVariant as Variant } from "./deliver-to-classes";
import { getShellDeliverTo } from "./load-shell";

/** The shopper's deliver-to control: reads the deliver-to cookie and the address book, so it renders per request. */
async function DeliverToLive({ variant, className }: { variant: Variant; className?: string }) {
    const data = await getShellDeliverTo();
    return <DeliverTo data={data} variant={variant} className={className} />;
}

/**
 * What the cached shell shows until the shopper's own choice streams in: the same box and icons as
 * the control with a bar for its label (as wide as "choose an address", what most visitors see), not
 * a button yet, so nothing shifts and nothing can be tapped half-loaded.
 */
function DeliverToPlaceholder({ variant, className }: { variant: Variant; className?: string }) {
    const t = useTranslations("delivery");
    if (variant === "tile") {
        return (
            <span aria-hidden="true" className={cn(deliverToClasses(variant), "text-muted-foreground", className)}>
                <MapPin className="size-5.5 shrink-0" />
                <LabelSkeleton>{t("chooseCityShort")}</LabelSkeleton>
            </span>
        );
    }
    return (
        <span aria-hidden="true" className={cn(deliverToClasses(variant), "text-muted-foreground", className)}>
            <MapPin className="size-4 shrink-0" />
            <span className="truncate font-bold">
                <LabelSkeleton>{t("chooseAddress")}</LabelSkeleton>
            </span>
            <ChevronDown className="size-3.5 shrink-0" />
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
