import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

/** The page names the tab itself: once the shell has streamed, the not-found file's own title comes too late. */
export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("errors");
    return { title: t("notFoundTitle"), robots: { index: false } };
}

/** Any unmatched path under a locale renders the shop's own 404 (inside the shop shell). */
export default function CatchAll() {
    notFound();
}
