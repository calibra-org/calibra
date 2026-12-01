import { useTranslations } from "next-intl";

import { Box } from "#/icons";

/** Brand mark + shop name that heads the public auth screens (sign-in, set / reset password). */
export function AuthBrand() {
    const site = useTranslations("Site");
    return (
        <div className="flex flex-col items-center gap-3 text-center">
            {/** Placeholder mark tinted Raayti Purple (as in the sidebar) until the owner supplies the logo SVGs. */}
            <div className="grid size-10 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <Box className="size-5" aria-hidden="true" />
            </div>
            <div className="flex flex-col items-center gap-0.5">
                <span className="font-semibold text-body text-foreground-heading">{site("name")}</span>
                <span className="text-meta text-muted-foreground">{site("tagline")}</span>
            </div>
        </div>
    );
}
