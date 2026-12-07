import { type MessageTree, pickMessages } from "@raayti/shared";
import type { ReactNode } from "react";

import { EnglishScope } from "./english-scope";

/**
 * Renders a page in English, left to right, whatever the console's locale: ships `namespaces` from
 * the English catalog (never the Persian one) and wraps the page in {@link EnglishScope}. For
 * operator pages whose content is technical (infrastructure: hostnames, image tags, byte counts,
 * durations, SQL), where Persian digits, units and RTL make the values harder to read. The shell
 * around it (sidebar, top bar) stays in the console's locale. Server component; used by pages.
 */
export async function EnglishOnly({ namespaces, children }: { namespaces: readonly string[]; children: ReactNode }) {
    const catalog = (await import("../../../messages/en.json")).default as MessageTree;
    return <EnglishScope messages={pickMessages(catalog, namespaces)}>{children}</EnglishScope>;
}
