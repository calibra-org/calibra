"use client";

import { NextIntlClientProvider, useLocale, useMessages } from "next-intl";
import { type ReactNode, useMemo } from "react";

import { type MessageTree, mergeMessages } from "./pick-messages";

/**
 * Adds a route segment's own namespaces to the messages its parent provider shipped, so a page
 * sends only what it adds (the shell's copy is not sent again with every page).
 */
export function MergeMessages({ messages, children }: { messages: MessageTree; children: ReactNode }) {
    const parent = useMessages() as MessageTree;
    const locale = useLocale();
    const merged = useMemo(() => mergeMessages(parent, messages), [parent, messages]);
    return (
        <NextIntlClientProvider locale={locale} messages={merged}>
            {children}
        </NextIntlClientProvider>
    );
}
