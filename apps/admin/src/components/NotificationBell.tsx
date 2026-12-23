"use client";

import { lazyComponent, preloadModule } from "@raayti/panel-kit/lazy-module";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { IconButton } from "#/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Bell } from "#/icons";
import { useNotifications, useNotificationStream } from "#/lib/queries/notifications";
import { cn } from "#/lib/utils";

import { handleNotificationKeys, NotificationPanelPlaceholder, NOTIFICATIONS_POPUP_MAX_HEIGHT } from "./notification-panel-frame";

const loadPanel = () => import("./notification-panel").then((module) => module.NotificationPanel);
const LazyNotificationPanel = lazyComponent(loadPanel, NotificationPanelPlaceholder);
/** Pointing at or focusing the bell fetches the panel, so a click finds it ready. A failed fetch is retried by the click. */
const warmPanel = () => void preloadModule(loadPanel)?.catch(() => undefined);

/**
 * The topbar bell: an unread mark, and the list of `NotificationPanel` in a popover. Live updates
 * arrive over the admin's Transmit channel; the list query polls as a fallback.
 */
export function NotificationBell() {
    const t = useTranslations("Notifications");
    const [open, setOpen] = useState(false);
    const query = useNotifications();
    useNotificationStream(query.channel);
    const unread = query.unread;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={(props) => (
                    <IconButton
                        {...props}
                        variant="ghost"
                        size="sm"
                        className="relative text-faint hover:text-foreground data-[popup-open]:text-foreground"
                        onPointerEnter={(event) => {
                            props.onPointerEnter?.(event);
                            warmPanel();
                        }}
                        onFocus={(event) => {
                            props.onFocus?.(event);
                            warmPanel();
                        }}
                        data-testid="topbar-notifications"
                        aria-label={unread > 0 ? t("labelWithCount", { count: unread }) : t("label")}
                    >
                        <Bell aria-hidden="true" />
                        <NotificationDot count={unread} />
                    </IconButton>
                )}
            />
            <PopoverContent
                align="end"
                sideOffset={8}
                aria-label={t("title")}
                onKeyDown={handleNotificationKeys}
                className={cn(
                    "flex w-[min(22.5rem,calc(100vw-1.5rem))] flex-col overflow-hidden p-0",
                    NOTIFICATIONS_POPUP_MAX_HEIGHT,
                )}
            >
                <LazyNotificationPanel query={query} onClose={() => setOpen(false)} />
            </PopoverContent>
        </Popover>
    );
}

/**
 * The bell's unread mark (spec §4.4): a 6px ink dot on the ghost button's top inline-end corner,
 * never a number — the exact count lives in the button's accessible label and the popover header.
 * Decorative, so it is hidden from assistive tech.
 */
export function NotificationDot({ count }: { count: number }) {
    if (!Number.isFinite(count) || count <= 0) return null;
    return (
        <span
            aria-hidden="true"
            data-testid="notification-badge"
            className="pointer-events-none absolute end-1 top-1 size-2 rounded-full bg-notification-dot ring-2 ring-sidebar"
        />
    );
}
