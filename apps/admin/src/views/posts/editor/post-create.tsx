"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { RecordPage } from "#/components/record/record-page";
import { RecordLoadError } from "#/components/record/record-states";
import { useRouter } from "#/lib/i18n/navigation";
import { postErrorMessage } from "#/lib/posts/post-helpers";
import { useCreatePost } from "#/lib/queries/posts";
import { routes } from "#/lib/routes";

import { EditorSkeleton } from "./editor-skeleton";

/**
 * `/posts/new` (blog spec §5.3): creates the post at once with the placeholder title «نوشتهٔ
 * بی‌عنوان» and replaces the address with its editor, as WordPress and Ghost do (autosave needs an
 * id). No leave guard: the stub is an ordinary draft, and an untouched one stays in the list.
 */
export function PostCreate() {
    const t = useTranslations("PostEditor");
    const tp = useTranslations("Posts");
    const router = useRouter();
    const create = useCreatePost();
    const [error, setError] = useState<string | null>(null);
    /** Strict Mode runs effects twice: one create per visit. */
    const started = useRef(false);

    const run = useCallback(() => {
        setError(null);
        create
            .mutateAsync({ title: { fa: tp("untitled") } })
            .then((post) => router.replace(routes.posts.detail.generate({ id: post.id }) as never))
            .catch((failure: unknown) => setError(postErrorMessage(failure) ?? t("createFailed")));
    }, [create, router, t, tp]);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        run();
    }, [run]);

    if (error === null) return <EditorSkeleton />;
    return (
        <RecordPage
            archetype="single"
            header={{ title: t("newTitle"), back: { href: routes.posts.list.generate(), label: t("backToList") }, sticky: false }}
            main={
                <div className="flex flex-col gap-2">
                    <p className="text-danger text-ui" role="alert">
                        {error}
                    </p>
                    <RecordLoadError onRetry={run} isRetrying={create.isPending} />
                </div>
            }
        />
    );
}
