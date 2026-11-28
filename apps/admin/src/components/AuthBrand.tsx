import { Box } from "lucide-react";
import { useTranslations } from "next-intl";

/** Brand mark + shop name that heads the public auth screens (sign-in, set / reset password). */
export function AuthBrand() {
    const site = useTranslations("Site");
    return (
        <div className="flex flex-col items-center gap-3 text-center">
            <div className="grid size-12 place-items-center rounded-xl border border-border/80 bg-card shadow-sm">
                <Box className="size-5 text-foreground" aria-hidden="true" />
            </div>
            <div className="flex flex-col items-center gap-0.5">
                <span className="font-semibold text-base leading-tight">{site("name")}</span>
                <span className="text-muted-foreground text-xs">{site("tagline")}</span>
            </div>
        </div>
    );
}
