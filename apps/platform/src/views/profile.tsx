"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";

import { PageHeader } from "#/components/PageHeader";
import { Page, Panel } from "#/components/Panel";
import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { ImagePlus, Trash2 } from "#/icons";
import { serverMessage } from "#/lib/errors";
import { useMe, useRemoveMyAvatar, useSetMyAvatar } from "#/lib/queries/me";

/** What the API accepts (`AVATAR_EXTNAMES`, up to `AVATAR_MAX_UPLOAD_MB`). */
const ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * «پروفایل»: the signed-in operator's own card. The photo is the one shops see beside this
 * operator's replies, in their support list and on the ticket's people card (with the name only,
 * never the email), so it is set here and nowhere else.
 */
export function ProfileView() {
    const t = useTranslations("Profile");
    const me = useMe();
    const upload = useSetMyAvatar();
    const remove = useRemoveMyAvatar();
    const input = useRef<HTMLInputElement>(null);
    const profile = me.data;
    const busy = upload.isPending || remove.isPending;

    const pick = (file: File | undefined) => {
        if (!file) return;
        if (file.size > MAX_BYTES) {
            toast.add({ title: t("tooLarge"), data: { tone: "error" } });
            return;
        }
        upload.mutate(file, {
            onSuccess: () => toast.add({ title: t("saved"), data: { tone: "success" } }),
            onError: (error) => toast.add({ title: serverMessage(error) ?? t("failed"), data: { tone: "error" } }),
        });
    };

    const initials = (profile?.name ?? "")
        .trim()
        .split(/\s+/u)
        .slice(0, 2)
        .map((word) => word.charAt(0))
        .join("");

    return (
        <Page className="max-w-3xl">
            <PageHeader title={t("title")} description={t("subtitle")} />
            <Panel title={t("photo")} description={t("photoHint")}>
                {profile ? (
                    <div className="flex flex-wrap items-center gap-5">
                        <Avatar className="size-24 text-2xl" aria-hidden="true">
                            {profile.avatar ? (
                                <AvatarImage
                                    src={profile.avatar.medium}
                                    srcSet={`${profile.avatar.medium} 1x, ${profile.avatar.large} 2x`}
                                    alt=""
                                    className="object-cover"
                                />
                            ) : null}
                            <AvatarFallback className="bg-avatar font-semibold text-avatar-foreground">
                                {initials || "?"}
                            </AvatarFallback>
                        </Avatar>
                        <div className="flex min-w-0 flex-1 flex-col gap-3">
                            <div className="flex min-w-0 flex-col">
                                <span className="truncate font-semibold text-base">
                                    <bdi>{profile.name}</bdi>
                                </span>
                                <span className="truncate text-muted-foreground text-xs">
                                    <bdi dir="ltr">{profile.email}</bdi>
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <input
                                    ref={input}
                                    type="file"
                                    accept={ACCEPT}
                                    className="sr-only"
                                    tabIndex={-1}
                                    aria-hidden="true"
                                    onChange={(event) => {
                                        pick(event.target.files?.[0]);
                                        event.target.value = "";
                                    }}
                                />
                                <Button size="sm" variant="primary" onClick={() => input.current?.click()} disabled={busy}>
                                    <ImagePlus className="size-4" aria-hidden="true" />
                                    {profile.avatar ? t("change") : t("upload")}
                                </Button>
                                {profile.avatar ? (
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        disabled={busy}
                                        onClick={() =>
                                            remove.mutate(undefined, {
                                                onError: (error) =>
                                                    toast.add({
                                                        title: serverMessage(error) ?? t("failed"),
                                                        data: { tone: "error" },
                                                    }),
                                            })
                                        }
                                    >
                                        <Trash2 className="size-4" aria-hidden="true" />
                                        {t("remove")}
                                    </Button>
                                ) : null}
                            </div>
                            <p className="text-muted-foreground text-xs">{t("formats")}</p>
                        </div>
                    </div>
                ) : (
                    <div className="flex items-center gap-5">
                        <Skeleton className="size-24 rounded-full" />
                        <Skeleton className="h-16 flex-1" />
                    </div>
                )}
            </Panel>
        </Page>
    );
}
