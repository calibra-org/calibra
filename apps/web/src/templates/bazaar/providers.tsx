"use client";

import { DirectionProvider } from "@base-ui/react/direction-provider";
import type { ReactNode } from "react";

import { LocaleAlternateProvider } from "#/components/layout/locale-alternate";
import { MoneyProvider } from "#/components/money";
import { QueryProvider, type ShopSeed } from "#/lib/client/query-provider";
import { useQuietRefresh } from "#/lib/client/use-quiet-refresh";
import type { MoneyFormatConfig } from "#/lib/format";

import { useNativeFeel } from "./lib/use-native-feel";
import { ToastProvider } from "./ui/toast";
import { useDragScrollDelegation } from "./ui/use-drag-scroll";

/**
 * Every client provider the bazaar tree needs, outer → inner: Base UI's direction (RTL for Persian,
 * so sliders, menus and drawers flip), TanStack Query seeded with the layout's cart / favourites /
 * session, the shop's money format, toasts, and the locale-neutral path registry for the language
 * switch. `NextIntlClientProvider` wraps this in the layout. It also mounts the template's native
 * touch plumbing once (`useNativeFeel`: iOS press states, keyboard inset, back/forward scroll) and
 * the quiet refresh of pages revisited from the router cache (`useQuietRefresh`).
 */
export function BazaarProviders({
    direction,
    money,
    seed,
    children,
}: {
    direction: "ltr" | "rtl";
    money: MoneyFormatConfig;
    seed: ShopSeed;
    children: ReactNode;
}) {
    useNativeFeel();
    useQuietRefresh();
    useDragScrollDelegation();
    return (
        <DirectionProvider direction={direction}>
            <QueryProvider seed={seed}>
                <MoneyProvider config={money}>
                    <ToastProvider>
                        <LocaleAlternateProvider>{children}</LocaleAlternateProvider>
                    </ToastProvider>
                </MoneyProvider>
            </QueryProvider>
        </DirectionProvider>
    );
}
