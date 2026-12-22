import { formatDesignTarget, parseDesignTarget } from "@raayti/shared/composer-target";
import { absoluteTitle } from "@raayti/shared/tab";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { EditorShellMount } from "#/composer/editor/mounts/shell-mount";
import { EDITOR_UI_LOCALE_COOKIE, editorUiLocale } from "#/composer/runtime/editor-cookie";
import { getEditorSession } from "#/lib/data";
import { composerMessages } from "#/lib/i18n/composer-messages";

/** The tab: "Shop design" and whose shop; `editor/tab.ts` names the open page once the editor runs. */
export async function generateMetadata(): Promise<Metadata> {
    const locale = editorUiLocale((await cookies()).get(EDITOR_UI_LOCALE_COOKIE)?.value);
    const messages = composerMessages(locale);
    const title = (messages.shell as { title?: string } | undefined)?.title ?? "";
    const session = await getEditorSession();
    return { title: { absolute: session ? absoluteTitle(locale, title, session.shop_name) : title } };
}

/**
 * `/__editor` — the Composer editor. Without a valid editor session (validated by the API: session,
 * shop, owner) this is the plain 404, so a shopper learns nothing about the route. With one, it
 * renders the lazy shell mount; the shell loads the draft through the editor BFF.
 */
export default async function EditorPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
    const session = await getEditorSession();
    if (!session) notFound();
    const { page } = await searchParams;
    const locale = editorUiLocale((await cookies()).get(EDITOR_UI_LOCALE_COOKIE)?.value);
    return (
        <EditorShellMount
            page={formatDesignTarget(parseDesignTarget(page) ?? { kind: "fixed", key: "home" })}
            locale={locale}
            shopName={session.shop_name}
            userId={session.user.id}
        />
    );
}
