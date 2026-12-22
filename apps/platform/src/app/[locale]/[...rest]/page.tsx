import { notFound } from "next/navigation";

import { tabMetadata } from "#/lib/tab/metadata";

export const generateMetadata = tabMetadata("notFound");

/** Any address no page matches: the console's own not-found page, not the framework's bare English one. */
export default function UnmatchedPage() {
    notFound();
}
