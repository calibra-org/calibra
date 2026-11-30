import { notFound } from "next/navigation";

import { EditorShellMount } from "#/composer/editor/mounts/shell-mount";
import { getEditorSession } from "#/lib/data";

/** Never cached: the editor is per session. */
export const dynamic = "force-dynamic";

const PAGES = new Set(["home", "product", "listing"]);

/**
 * `/__editor` — the Composer editor. Without a valid editor session (validated by the API: session,
 * shop, permission) this is the plain 404, so a shopper learns nothing about the route. With one, it
 * renders the lazy shell mount; the shell loads the draft through the editor BFF.
 */
export default async function EditorPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
    const session = await getEditorSession();
    if (!session) notFound();
    const { page } = await searchParams;
    return <EditorShellMount page={page && PAGES.has(page) ? page : "home"} locale="fa" shopName={session.shop_name} />;
}
