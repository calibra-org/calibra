import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

/** One build-time value for the catch-all (Cache Components); every other path renders on demand. */
export function generateStaticParams(): { rest: string[] }[] {
    return [{ rest: ["__shell__"] }];
}

/** The page names the tab itself: once the shell has streamed, the not-found file's own title comes too late. */
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("errors");
    return { title: t("notFoundTitle"), robots: { index: false } };
}

/** Any unmatched path (and the reserved internal-tree guard) renders the shop's own 404 inside the chrome. */
export default function CatchAll() {
    notFound();
}
