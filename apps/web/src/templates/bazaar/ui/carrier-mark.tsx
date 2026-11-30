import { Store, Truck } from "lucide-react";
import Image from "next/image";

import { carrierLogoSrc } from "#/lib/carriers";
import { cn } from "#/templates/bazaar/lib/cn";

const SIZE = {
    sm: { box: "size-8 rounded-control", icon: "size-4", px: 32 },
    md: { box: "size-11 rounded-card", icon: "size-5", px: 44 },
} as const;

/**
 * Who delivers a shipping option, as a square tile: the carrier's official logo (Tipax, Iran Post,
 * Chapar, …), the shop's own courier (truck) or pickup (store). Decorative — the option's title
 * names the carrier in text right beside it.
 */
export function CarrierMark({
    carrierCode,
    mode,
    size = "md",
    className,
}: {
    carrierCode: string | null | undefined;
    mode: "scheduled" | "carrier" | "pickup";
    size?: keyof typeof SIZE;
    className?: string;
}) {
    const src = carrierLogoSrc(carrierCode);
    const dims = SIZE[size];
    const Icon = mode === "pickup" ? Store : Truck;
    return (
        <span
            aria-hidden="true"
            data-carrier={carrierCode ?? mode}
            className={cn(
                "grid shrink-0 place-items-center overflow-hidden border border-divider bg-surface",
                dims.box,
                className,
            )}
        >
            {src ? (
                <Image src={src} alt="" width={dims.px} height={dims.px} unoptimized className="size-[78%] object-contain" />
            ) : (
                <Icon className={cn(dims.icon, "text-muted-foreground")} />
            )}
        </span>
    );
}
