"use client";

import { lazyComponent, preloadModule } from "@raayti/panel-kit/lazy-module";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { IconButton } from "#/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Skeleton } from "#/components/ui/skeleton";
import { LifeBuoy } from "#/icons";
import { formatNumber } from "#/lib/format";
import { usePathname } from "#/lib/i18n/navigation";
import { useSupportCounts } from "#/lib/queries/support";
import { refFromPath } from "#/lib/support/entry";
import { registerSupportReporter } from "#/lib/support/report";
import { useOpenNewTicket } from "#/views/support/new/use-open-new-ticket";

const loadPanel = () => import("./support-menu-panel").then((module) => module.SupportMenuPanel);
const LazySupportMenuPanel = lazyComponent(loadPanel, SupportMenuPlaceholder);
/** Pointing at or focusing the button fetches the panel, so a click finds it ready. */
const warmPanel = () => void preloadModule(loadPanel)?.catch(() => undefined);

function SupportMenuPlaceholder() {
    return (
        <div className="flex flex-col gap-1 p-2" aria-busy="true">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-8 w-full" />
        </div>
    );
}

/**
 * The top bar's help button (`docs/support.md` §2 "Entry points"): a ghost lifebuoy between the
 * theme toggle and the bell, dotted while a ticket waits on the shop. Its popover holds
 * `SupportMenuPanel`, whose code and data load only once it opens.
 */
export function SupportMenu() {
    const t = useTranslations("Support.shell");
    const locale = useLocale() as Locale;
    const [open, setOpen] = useState(false);
    const counts = useSupportCounts({ staleTime: 60_000 });
    const waiting = counts.data?.awaiting_you ?? 0;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={(props) => (
                    <IconButton
                        {...props}
                        variant="ghost"
                        size="sm"
                        aria-label={waiting > 0 ? t("labelWaiting", { count: formatNumber(waiting, locale) }) : t("label")}
                        className="relative"
                        onPointerEnter={(event) => {
                            props.onPointerEnter?.(event);
                            warmPanel();
                        }}
                        onFocus={(event) => {
                            props.onFocus?.(event);
                            warmPanel();
                        }}
                        data-testid="support-menu-trigger"
                    >
                        <LifeBuoy className="size-4" aria-hidden="true" />
                        {waiting > 0 ? (
                            <span aria-hidden="true" className="absolute end-1 top-1 size-1.5 rounded-full bg-warning-dot" />
                        ) : null}
                    </IconButton>
                )}
            />
            <PopoverContent align="end" sideOffset={8} className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-1 p-1.5">
                <LazySupportMenuPanel waiting={waiting} onClose={() => setOpen(false)} />
            </PopoverContent>
        </Popover>
    );
}

/**
 * Lets an error toast offer «گزارش به پشتیبانی» (`#/lib/support/report`): registers, for as long as
 * the shop shell is mounted, how to open the new-ticket page with the failed call's request id and
 * the page's record.
 */
export function SupportReporterBridge() {
    const t = useTranslations("Support.shell");
    const openNew = useOpenNewTicket();
    const pathname = usePathname();
    useEffect(() => {
        registerSupportReporter({
            label: t("reportToast"),
            open: (requestId) => openNew({ requestId: requestId ?? undefined, ref: refFromPath(pathname) }),
            openEntry: (entry) => openNew(entry),
        });
        return () => registerSupportReporter(null);
    }, [t, openNew, pathname]);
    return null;
}
