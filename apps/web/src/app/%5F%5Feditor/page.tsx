import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { EditorShellMount } from "#/composer/editor/mounts/shell-mount";
import { EDITOR_UI_LOCALE_COOKIE, editorUiLocale } from "#/composer/runtime/editor-cookie";
import { getEditorSession } from "#/lib/data";
import { composerMessages } from "#/lib/i18n/composer-messages";

/** Never cached: the editor is per session. */
export const dynamic = "force-dynamic";

/** The tab title: the feature's one name ("Shop design"), in the editor's language. */
export async function generateMetadata(): Promise<Metadata> {
    const locale = editorUiLocale((await cookies()).get(EDITOR_UI_LOCALE_COOKIE)?.value);
    const messages = await composerMessages(locale);
    return { title: (messages.shell as { title?: string } | undefined)?.title ?? "" };
}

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
    const locale = editorUiLocale((await cookies()).get(EDITOR_UI_LOCALE_COOKIE)?.value);
    return (
        <EditorShellMount
            page={page && PAGES.has(page) ? page : "home"}
            locale={locale}
            shopName={session.shop_name}
            userId={session.user.id}
        />
    );
}
