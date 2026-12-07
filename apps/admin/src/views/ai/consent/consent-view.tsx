"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { EMPTY_PROOF, proofIsEmpty, type ReauthProof, ReauthField, requestReauthToken } from "#/components/reauth-field";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "#/components/ui/card";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { AlertTriangle, ShieldCheck } from "#/icons";
import { formatDateTime } from "#/lib/format";
import { AccountLink } from "#/lib/i18n/navigation";
import type { AiAccess } from "#/lib/queries/ai";
import { apiMutate, proxyErrorMessage, staffMutate } from "#/lib/queries/api-client";
import { accountRoutes } from "#/lib/routes";
import { apiErrorCode } from "#/views/profile/errors";

import {
    accessOptions,
    blockedReason,
    type ConsentClient,
    consentReauthPurpose,
    type ConsentRequest,
    type ConsentShop,
    type ConsentState,
    defaultAccess,
    initialShop,
    needsReauth,
    shownWarnings,
} from "./consent-model";
import { isAllowedRedirectUri } from "./redirect-rule";

interface ConsentViewProps {
    state: ConsentState;
    locale: Locale;
    /** The signed-in account, shown so the person knows which account they are connecting. */
    account: { email: string | null; hasPhone: boolean } | null;
}

/** Approve and deny errors this page explains; anything else reads as the API's message or a generic failure. */
const DECISION_ERRORS: ReadonlySet<string> = new Set([
    "E_AI_DISABLED",
    "E_AI_STAFF_ACCESS",
    "E_AI_ACCESS_ABOVE_REQUEST",
    "E_AI_UNVERIFIED_CLIENT",
    "E_OAUTH_REQUEST_NOT_FOUND",
    "E_OAUTH_REQUEST_EXPIRED",
    "E_OAUTH_REQUEST_USED",
    "E_REAUTH_FAILED",
    "E_REAUTH_REQUIRED",
    "E_REAUTH_CODE_INVALID",
    "E_INVALID_CREDENTIALS",
    "E_ROLE_REQUIRED",
]);

/**
 * The consent screen an AI app sends the merchant to (`docs/mcp.md` §2.4, §4.1.6): who is asking
 * (a verified app by name, an unverified one by where it sends the browser back), which one shop
 * and what access, then allow or deny. Both answer `{ redirect_to }`, which is checked again with
 * the redirect rule before the browser goes there.
 */
export function ConsentView({ state, locale, account }: ConsentViewProps) {
    const t = useTranslations("ai.consent");
    if (state.kind !== "live") {
        const key = state.kind === "error" ? (`errors.page.${state.error}` as const) : (`states.${state.kind}` as const);
        return (
            <Card>
                <CardHeader className="items-center text-center">
                    <CardTitle className="text-heading">
                        <h1>{t(`${key}.title`)}</h1>
                    </CardTitle>
                    <CardDescription>{t(`${key}.description`)}</CardDescription>
                </CardHeader>
                <CardContent className="flex justify-center">
                    <Button render={<AccountLink href={accountRoutes.root.generate()} />}>{t("continue")}</Button>
                </CardContent>
            </Card>
        );
    }
    return <ConsentForm request={state.request} locale={locale} account={account} />;
}

/** Where the browser goes after a decision; `null` while the person is still deciding. */
type Leaving = { kind: "leaving" } | { kind: "unsafe" } | null;

function ConsentForm({ request, locale, account }: { request: ConsentRequest } & Omit<ConsentViewProps, "state">) {
    const t = useTranslations("ai.consent");
    const common = useTranslations("ai.common");
    const roles = useTranslations("Roles");
    const [shopSlug, setShopSlug] = useState<string | null>(() => initialShop(request.shops)?.slug ?? null);
    const shop = request.shops.find((row) => row.slug === shopSlug) ?? null;
    const [access, setAccess] = useState<AiAccess | null>(() => defaultAccess(shop, request.client));
    const [proof, setProof] = useState<ReauthProof>(EMPTY_PROOF);
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState<"allow" | "deny" | null>(null);
    const [leaving, setLeaving] = useState<Leaving>(null);

    const options = accessOptions(shop);
    const reauth = needsReauth(shop, access, request.client);
    const connectable = request.shops.some((row) => blockedReason(row) === null);

    const pickShop = (slug: string) => {
        setShopSlug(slug);
        setAccess(defaultAccess(request.shops.find((row) => row.slug === slug) ?? null, request.client));
        setError(null);
    };

    const errorText = (failure: unknown): string => {
        const code = apiErrorCode(failure);
        if (code !== null && DECISION_ERRORS.has(code)) return t(`errors.decision.${code}` as Parameters<typeof t>[0]);
        return proxyErrorMessage(failure) ?? t("errors.decision.failed");
    };

    /** Go back to the app, but only to a URI the redirect rule accepts (§4.1.6). */
    const leave = (redirectTo: string) => {
        if (!isAllowedRedirectUri(redirectTo)) {
            setLeaving({ kind: "unsafe" });
            return;
        }
        setLeaving({ kind: "leaving" });
        window.location.assign(redirectTo);
    };

    const allow = async (event: FormEvent) => {
        event.preventDefault();
        if (shop === null || access === null || pending !== null) return;
        setError(null);
        if (reauth && proofIsEmpty(proof)) {
            setError(t("errors.decision.proofRequired"));
            return;
        }
        setPending("allow");
        try {
            const reauthToken = reauth ? await requestReauthToken(proof, locale, consentReauthPurpose(request.id)) : undefined;
            const result = await apiMutate<{ data: { redirect_to: string } }>("POST", "ai/authorizations", {
                shop: shop.slug,
                locale,
                body: { request_id: request.id, access, ...(reauthToken === undefined ? {} : { reauth_token: reauthToken }) },
            });
            leave(result.data.redirect_to);
        } catch (failure) {
            setError(errorText(failure));
        } finally {
            setPending(null);
        }
    };

    const deny = async () => {
        if (pending !== null) return;
        setError(null);
        setPending("deny");
        try {
            const result = await staffMutate<{ data: { redirect_to: string } }>(
                "POST",
                `oauth/requests/${encodeURIComponent(request.id)}/deny`,
                { locale },
            );
            leave(result.data.redirect_to);
        } catch (failure) {
            setError(errorText(failure));
        } finally {
            setPending(null);
        }
    };

    if (leaving !== null) {
        return (
            <Card>
                <CardHeader className="items-center text-center">
                    <CardTitle className="text-heading">
                        <h1>{t(leaving.kind === "leaving" ? "leaving.title" : "unsafeRedirect.title")}</h1>
                    </CardTitle>
                    <CardDescription>
                        {t(leaving.kind === "leaving" ? "leaving.description" : "unsafeRedirect.description")}
                    </CardDescription>
                </CardHeader>
            </Card>
        );
    }

    return (
        <Card>
            <ClientIdentity client={request.client} />
            <form onSubmit={allow} noValidate>
                <CardContent className="flex flex-col gap-5">
                    <p className="text-muted-foreground text-ui">
                        {account?.email ? t.rich("asksAs", { account: () => <bdi dir="ltr">{account.email}</bdi> }) : t("asks")}
                    </p>
                    <Warnings client={request.client} />
                    {connectable ? (
                        <>
                            <fieldset className="grid gap-2">
                                <legend className="mb-2 font-medium text-ui">{t("shop.label")}</legend>
                                <RadioGroup
                                    value={shopSlug ?? ""}
                                    onValueChange={(value) => pickShop(String(value))}
                                    className="gap-2"
                                >
                                    {request.shops.map((row) => (
                                        <ShopOption key={row.slug} shop={row} roleLabel={roles(row.role)} />
                                    ))}
                                </RadioGroup>
                                <p className="text-muted-foreground text-meta">{t("shop.hint")}</p>
                            </fieldset>
                            <fieldset className="grid gap-2">
                                <legend className="mb-2 font-medium text-ui">{t("access.label")}</legend>
                                <RadioGroup
                                    value={access ?? ""}
                                    onValueChange={(value) => {
                                        setAccess(value as AiAccess);
                                        setError(null);
                                    }}
                                    className="gap-2"
                                >
                                    {options.map((option) => (
                                        <RadioCard
                                            key={option}
                                            value={option}
                                            className="items-start py-2.5"
                                            data-testid={`consent-access-${option}`}
                                        >
                                            <span className="flex min-w-0 flex-col gap-0.5">
                                                <span className="font-medium text-foreground text-ui">
                                                    {common(`access.${option}`)}
                                                </span>
                                                <span className="text-meta text-muted-foreground">
                                                    {common(`accessHint.${option}`)}
                                                </span>
                                            </span>
                                        </RadioCard>
                                    ))}
                                </RadioGroup>
                                {options.length === 1 && (
                                    <p className="text-muted-foreground text-meta">
                                        {request.requested_access === "read" ? t("access.requestedRead") : t("access.cappedRead")}
                                    </p>
                                )}
                            </fieldset>
                            {reauth && (
                                <div className="grid gap-3 rounded-md border border-border p-3">
                                    <p className="text-ui">{t("reauth")}</p>
                                    <ReauthField
                                        id="consent-proof"
                                        value={proof}
                                        onChange={setProof}
                                        hasPhone={account?.hasPhone ?? false}
                                    />
                                </div>
                            )}
                            <p className="text-muted-foreground text-meta">{t("never")}</p>
                        </>
                    ) : (
                        <p className="rounded-md bg-muted px-3 py-2 text-ui">{t("noShops")}</p>
                    )}
                    {error !== null && (
                        <p role="alert" className="text-danger text-ui">
                            {error}
                        </p>
                    )}
                </CardContent>
                <CardFooter className="flex flex-col items-stretch gap-3">
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button
                            type="button"
                            onClick={deny}
                            isLoading={pending === "deny"}
                            disabled={pending !== null}
                            data-testid="consent-deny"
                        >
                            {t("deny")}
                        </Button>
                        {connectable && (
                            <Button
                                variant="primary"
                                type="submit"
                                isLoading={pending === "allow"}
                                disabled={pending !== null || shop === null || access === null}
                                data-testid="consent-allow"
                            >
                                {t("allow")}
                            </Button>
                        )}
                    </div>
                    <p className="text-muted-foreground text-meta">
                        {t("expires", { time: formatDateTime(request.expires_at, locale) })}
                    </p>
                </CardFooter>
            </form>
        </Card>
    );
}

/**
 * Who is asking. A verified app leads with its name and a "verified" badge, the host second. An
 * unverified app leads with where it sends the browser back (the only thing Raayti can vouch for),
 * and its self-chosen name follows in quotes, labelled as such (`docs/mcp.md` §4.1.6).
 */
function ClientIdentity({ client }: { client: ConsentClient }) {
    const t = useTranslations("ai.consent");
    const common = useTranslations("ai.common");
    if (client.verified) {
        return (
            <CardHeader className="items-center gap-2 text-center">
                <CardTitle className="flex items-center gap-2 text-heading">
                    <h1 data-testid="consent-identity">
                        <bdi>{client.name}</bdi>
                    </h1>
                    <Badge tone="success" tinted>
                        <ShieldCheck aria-hidden="true" />
                        {common("verified")}
                    </Badge>
                </CardTitle>
                <CardDescription>
                    {t.rich("returnsTo", { host: () => <bdi dir="ltr">{client.redirect_host}</bdi> })}
                </CardDescription>
            </CardHeader>
        );
    }
    return (
        <CardHeader className="items-center gap-2 text-center">
            <p className="text-muted-foreground text-meta">{t("unverifiedLead")}</p>
            <CardTitle className="text-heading">
                <h1 data-testid="consent-identity">
                    <bdi dir="ltr">{client.redirect_host}</bdi>
                </h1>
            </CardTitle>
            <CardDescription className="flex flex-col items-center gap-0.5">
                <span>
                    «<bdi>{client.name}</bdi>»
                </span>
                <span className="text-meta">{t("nameByApp")}</span>
            </CardDescription>
        </CardHeader>
    );
}

function Warnings({ client }: { client: ConsentClient }) {
    const t = useTranslations("ai.consent.warnings");
    const warnings = shownWarnings(client);
    if (warnings.length === 0) return null;
    return (
        <ul className="flex flex-col gap-2" data-testid="consent-warnings">
            {warnings.map((warning) => (
                <li key={warning} className="flex items-start gap-2 rounded-md bg-warning-subtle px-3 py-2 text-ui text-warning">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>{t(warning)}</span>
                </li>
            ))}
        </ul>
    );
}

function ShopOption({ shop, roleLabel }: { shop: ConsentShop; roleLabel: string }) {
    const t = useTranslations("ai.consent.shop");
    const blocked = blockedReason(shop);
    return (
        <RadioCard
            value={shop.slug}
            disabled={blocked !== null}
            className="items-start py-2.5"
            data-testid={`consent-shop-${shop.slug}`}
        >
            <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                    <span className="truncate font-medium text-foreground text-ui">{shop.name}</span>
                    <span className="text-meta text-muted-foreground">{roleLabel}</span>
                </span>
                {blocked !== null && <span className="text-meta text-muted-foreground">{t(`blocked.${blocked}`)}</span>}
                {blocked === null && shop.existing_connection && (
                    <span className="text-meta text-muted-foreground">{t("existing")}</span>
                )}
            </span>
        </RadioCard>
    );
}
