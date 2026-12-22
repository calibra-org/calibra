import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { NotFoundView } from "#/templates/bazaar/views/system";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("errors");
    return { title: t("notFoundTitle"), robots: { index: false } };
}

/** 404 thrown above the route groups (e.g. an unknown locale segment): no chrome, still a way home. */
export default function RootNotFound() {
    return <NotFoundView />;
}
