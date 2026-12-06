import { notFound } from "next/navigation";

import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

interface PageProps {
    params: Promise<{ locale: string; shop: string; id: string }>;
}

/**
 * The old `/media/{id}` deep link. The details sheet is the `?sheets=media.detail~<id>` layer over
 * the library now, so this only redirects there (links already shared keep working). An unparseable
 * id 404s here rather than opening an empty sheet.
 */
export default async function MediaDeepLinkPage({ params }: PageProps) {
    const { locale, shop, id } = await params;
    const numericId = Number.parseInt(id, 10);
    if (!Number.isFinite(numericId) || numericId <= 0 || String(numericId) !== id) notFound();
    redirect({
        href: routes.media.library.generate(undefined, { sheets: [{ sheet: "media.detail", entity: String(numericId) }] }),
        locale,
        shop,
    });
}
