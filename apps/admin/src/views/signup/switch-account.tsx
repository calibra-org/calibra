"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { UserAvatar } from "#/components/UserAvatar";
import { ArrowDown, Store } from "#/icons";
import { AccountLink } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";

interface SwitchAccountProps {
    /** The one-time handoff code, posted back untouched. */
    code: string;
    csrf: string;
    current: { name: string; email: string };
}

function AccountRow({
    picture,
    label,
    name,
    detail,
}: {
    picture: ReactNode;
    label: string;
    name: ReactNode;
    detail?: ReactNode;
}) {
    return (
        <div className="flex items-center gap-3 rounded-lg border border-border px-4 py-3">
            {picture}
            <div className="min-w-0 flex-1">
                <p className="text-meta text-muted-foreground">{label}</p>
                <p className="truncate font-medium text-foreground text-ui">{name}</p>
                {detail ? <p className="truncate text-meta text-muted-foreground">{detail}</p> : null}
            </div>
        </div>
    );
}

/** Asks before a finished signup replaces the account this browser is signed in with: which one goes, which one comes. */
export function SwitchAccount({ code, csrf, current }: SwitchAccountProps) {
    const t = useTranslations("SignupHandoff");
    const [entering, setEntering] = useState(false);
    return (
        <Card>
            <CardHeader className="items-center gap-2 text-center">
                <CardTitle className="text-heading">
                    <h1>{t("title")}</h1>
                </CardTitle>
                <CardDescription className="text-balance">{t("body")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6 pt-5">
                <div className="flex flex-col gap-2">
                    <AccountRow
                        picture={
                            <UserAvatar
                                image={null}
                                displayName={current.name}
                                email={current.email}
                                px={40}
                                className="size-10 text-ui"
                            />
                        }
                        label={t("current")}
                        name={<bdi>{current.name || current.email}</bdi>}
                        detail={
                            current.email && current.email !== current.name ? <bdi dir="ltr">{current.email}</bdi> : undefined
                        }
                    />
                    <ArrowDown aria-hidden="true" className="size-4 self-center text-muted-foreground" />
                    <AccountRow
                        picture={
                            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                                <Store aria-hidden="true" className="size-5" />
                            </span>
                        }
                        label={t("next")}
                        name={t("nextName")}
                        detail={t("nextDetail")}
                    />
                </div>
                <form
                    method="post"
                    action="/api/signup-handoff"
                    onSubmit={() => setEntering(true)}
                    className="flex flex-col gap-2"
                >
                    <input type="hidden" name="code" value={code} />
                    <input type="hidden" name="csrf" value={csrf} />
                    <Button type="submit" variant="primary" size="lg" isLoading={entering} className="w-full">
                        {t("proceed")}
                    </Button>
                    <Button
                        variant="ghost"
                        size="lg"
                        className="w-full"
                        render={<AccountLink href={accountRoutes.root.generate()} />}
                    >
                        {t("cancel")}
                    </Button>
                </form>
            </CardContent>
        </Card>
    );
}
