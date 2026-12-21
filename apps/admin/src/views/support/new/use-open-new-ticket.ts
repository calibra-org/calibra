"use client";

import { useCallback } from "react";

import { usePathname, useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { newTicketSearch, type SupportEntry } from "#/lib/support/entry";

/** The `/support/new` link for an entry, remembering the page it was opened from. */
export function newTicketHref(entry: SupportEntry, from?: string | null): string {
    return routes.support.create.generate(undefined, newTicketSearch(entry, from));
}

/**
 * Opens the «تیکت جدید» page from any entry point (sidebar, top bar, palette, a record's «گزارش
 * مشکل», an error toast) with its topic, record and failed request, and the current page as `from`.
 */
export function useOpenNewTicket(): (entry: SupportEntry) => void {
    const router = useRouter();
    const pathname = usePathname();
    return useCallback((entry: SupportEntry) => router.push(newTicketHref(entry, pathname) as never), [router, pathname]);
}
