import { useTranslations } from "next-intl";

import { RaaytiLogo } from "#/components/RaaytiLogo";

/** Raayti's logo and what this is: heads the public auth screens (sign-in, set / reset password). */
export function AuthBrand() {
    const site = useTranslations("Site");
    return (
        <div className="flex flex-col items-center gap-3 text-center">
            <RaaytiLogo className="h-10" />
            <span className="text-meta text-muted-foreground">{site("tagline")}</span>
        </div>
    );
}
