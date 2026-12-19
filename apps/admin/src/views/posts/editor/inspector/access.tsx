"use client";

import { useTranslations } from "next-intl";

import { Lock } from "#/icons";

export interface InspectorAccess {
    /** `posts.publish`: publish, schedule, visibility, pin, the first-publish date. */
    canPublish: boolean;
    /** Staff on a live or scheduled post: every meta field but the focus keyword is read-only (§3.2.1). */
    metaLocked: boolean;
    trashed: boolean;
}

/** The note on a group whose fields staff cannot change on a live post. */
export function LockedNote() {
    const t = useTranslations("PostEditor.fields");
    return (
        <p className="flex items-start gap-2 text-meta text-muted-foreground" data-testid="post-live-locked">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {t("liveLockedHint")}
        </p>
    );
}
