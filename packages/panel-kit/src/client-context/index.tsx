import { type ClientPart, type ClientScreen, parseClientBrowser, parseClientScreen } from "@raayti/shared/client-context";
import { providerName } from "@raayti/shared/provider-logos";

import { Monitor, Smartphone, Tablet } from "../icons";
import { cn } from "../lib/cn";
import { ProviderLogo } from "../provider-logo";

export { parseClientBrowser, parseClientScreen, type ClientPart, type ClientScreen };

/**
 * One browser or operating system from a support ticket's device context: its logo from the shared
 * registry, its name in the panel's language and the version in Latin digits, on one line that
 * truncates instead of wrapping. Both operator panels draw the context with these, so a ticket reads
 * the same in the shop dashboard and the console.
 */
export function ClientPartLine({ part, locale, className }: { part: ClientPart; locale: string; className?: string }) {
    const name = providerName(part.code, locale) ?? part.name;
    return (
        <span className={cn("inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap", className)} title={part.name}>
            <ProviderLogo code={part.code} name={part.name} size="xs" />
            <span className="truncate">{name}</span>
            {part.version ? (
                <bdi dir="ltr" className="shrink-0 text-muted-foreground tabular-nums">
                    {part.version}
                </bdi>
            ) : null}
        </span>
    );
}

const SCREEN_ICON = { phone: Smartphone, tablet: Tablet, desktop: Monitor } as const;

/** A screen size with a phone, tablet or monitor icon by its width, the figures always `1440×900` left to right. */
export function ClientScreenLine({ screen, label, className }: { screen: ClientScreen; label?: string; className?: string }) {
    const Icon = SCREEN_ICON[screen.kind];
    return (
        <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)} title={label}>
            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <bdi dir="ltr" className="tabular-nums">
                {screen.width}×{screen.height}
            </bdi>
        </span>
    );
}
