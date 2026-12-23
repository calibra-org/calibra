"use client";

import { useTranslations } from "next-intl";
import { type ComponentType, type SVGProps, useActionState, useEffect, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Switch } from "#/components/ui/switch";
import { Check, Cookie, CookingPot, Gem, Palette, Shirt, Smartphone, Sparkles, Store } from "#/icons";
import { createShopAction, type CreateShopState } from "#/lib/account-actions";
import { AccountLink } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";
import { normaliseSlugInput, SHOP_KINDS, type ShopKind, type SlugNote, slugNote } from "#/lib/shops/new-shop";
import { cn } from "#/lib/utils";
import { ContactChange } from "#/views/profile/contact-change";

import { suggestShopSlug } from "./slug";
import { useSlugCheck } from "./use-slug-check";

interface NewShopViewProps {
    locale: string;
    meter: { used: number; max: number };
    phoneVerified: boolean;
    /** The account's current mobile number, prefilled so an unverified one is verified in place. */
    phone: string | null;
}

const INITIAL: CreateShopState = { ok: false, error: null };

/** API and local error codes this form explains; anything else reads as a generic failure. */
const KNOWN_ERRORS = new Set([
    "name_required",
    "slug_invalid",
    "E_SLUG_TAKEN",
    "E_SLUG_RESERVED",
    "E_SLUG_BLOCKED",
    "E_SLUG_INVALID",
    "E_SHOP_LIMIT_REACHED",
    "E_TOO_MANY_REQUESTS",
    "E_SIGNUP_RATE_LIMITED",
]);

const KIND_ICON: Record<ShopKind, ComponentType<SVGProps<SVGSVGElement>>> = {
    fashion: Shirt,
    digital: Smartphone,
    beauty: Sparkles,
    home: CookingPot,
    food: Cookie,
    jewellery: Gem,
    handicraft: Palette,
    other: Store,
};

/**
 * Creating a shop from the account (`/shops/new`), with the questions the site's sign-up asks: what the
 * shop sells, its name and address, and whether it opens with samples. An account without a verified
 * mobile number verifies it first (the API's `E_PHONE_VERIFICATION_REQUIRED`, asked up front so nobody
 * types a shop name for nothing). The account's creation quota (shops it created against its cap, not
 * the shops it belongs to) shows under the title; at the cap the page says why instead of the form.
 * Success lands in the new shop's dashboard with a full load.
 */
export function NewShopView({ locale, meter, phoneVerified, phone }: NewShopViewProps) {
    const t = useTranslations("NewShop");
    const [verified, setVerified] = useState(phoneVerified);
    const [state, action, pending] = useActionState(createShopAction, INITIAL);
    const atCap = meter.max > 0 && meter.used >= meter.max;
    const needsPhone = !verified || state.error === "E_PHONE_VERIFICATION_REQUIRED";

    useEffect(() => {
        if (state.ok && state.redirectTo) window.location.assign(state.redirectTo);
    }, [state]);

    return (
        <section className="mx-auto flex w-full max-w-xl flex-col gap-4">
            <PageHeader
                title={t("title")}
                subtitle={t("meter", { used: meter.used, max: meter.max })}
                back={{ href: accountRoutes.shops.generate(), label: t("back") }}
            />

            {atCap ? (
                <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                    <p className="text-body">{t("capReached", { max: meter.max })}</p>
                    <Button size="sm" className="self-start" render={<AccountLink href={accountRoutes.shops.generate()} />}>
                        {t("back")}
                    </Button>
                </div>
            ) : (
                <>
                    {needsPhone && (
                        <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:p-5">
                            <h2 className="font-semibold text-body">{t("phone.title")}</h2>
                            <p className="text-muted-foreground text-ui">{t("phone.description")}</p>
                            <ContactChange
                                kind="phone"
                                current={phone}
                                onDone={(account) => setVerified(account.phone_verified)}
                            />
                        </div>
                    )}
                    <ShopForm
                        locale={locale}
                        max={meter.max}
                        state={state}
                        action={action}
                        /** Success navigates with a full load: the button stays busy until the new page is there. */
                        pending={pending || state.ok}
                        needsPhone={needsPhone}
                    />
                </>
            )}
        </section>
    );
}

interface ShopFormProps {
    locale: string;
    max: number;
    state: CreateShopState;
    action: (data: FormData) => void;
    pending: boolean;
    needsPhone: boolean;
}

function ShopForm({ locale, max, state, action, pending, needsPhone }: ShopFormProps) {
    const t = useTranslations("NewShop");
    const [kind, setKind] = useState<ShopKind | null>(null);
    const [samples, setSamples] = useState(true);
    const [name, setName] = useState("");
    const [slug, setSlug] = useState("");
    const [slugEdited, setSlugEdited] = useState(false);
    /** The free variant filled in for the owner because the name's plain address was gone. */
    const [adjusted, setAdjusted] = useState<string | null>(null);
    /** The refusal belongs to what was sent; changing a field takes it away. */
    const [answered, setAnswered] = useState<CreateShopState | null>(null);
    const refusal = state.error !== null && answered !== state ? state : null;

    const check = useSlugCheck(slug);
    const alternative = check.verdict?.available === false ? check.verdict.suggestions[0] : undefined;
    if (!slugEdited && alternative !== undefined && alternative !== slug) {
        setSlug(alternative);
        setAdjusted(alternative);
    }

    const errorText = (): string | null => {
        if (refusal === null || refusal.error === null || refusal.error === "E_PHONE_VERIFICATION_REQUIRED") return null;
        if (refusal.error === "E_SHOP_LIMIT_REACHED") return t("errors.E_SHOP_LIMIT_REACHED", { max: refusal.meta?.max ?? max });
        return KNOWN_ERRORS.has(refusal.error) ? t(`errors.${refusal.error}`) : t("errors.failed");
    };
    const error = errorText();
    const slugRefused = refusal?.field === "slug";
    const nameRefused = refusal?.field === "name";
    const note = slugNote({ slug, ...check, adjusted: adjusted !== null && adjusted === slug });
    const pickSlug = (next: string) => {
        setSlugEdited(true);
        setSlug(next);
        setAnswered(state);
    };

    return (
        <form
            action={action}
            onSubmit={(event) => {
                /** The page already shows why this address is refused: asking again would only spend a try. */
                if (note.kind !== "refused") return;
                event.preventDefault();
                document.getElementById("new-shop-slug")?.focus();
            }}
            className="flex flex-col gap-6 rounded-lg border border-border bg-card p-4 sm:p-5"
            noValidate
        >
            <input type="hidden" name="__locale" value={locale} />
            <input type="hidden" name="shop_kind" value={kind ?? ""} />
            <input type="hidden" name="with_samples" value={samples ? "1" : "0"} />

            <fieldset className="flex flex-col gap-2.5" disabled={pending}>
                <legend className="mb-2.5 font-medium text-foreground text-ui">
                    {t("kind.title")} <span className="font-normal text-muted-foreground">{t("kind.optional")}</span>
                </legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {SHOP_KINDS.map((key) => {
                        const Icon = KIND_ICON[key];
                        const chosen = kind === key;
                        return (
                            <button
                                key={key}
                                type="button"
                                aria-pressed={chosen}
                                onClick={() => setKind(chosen ? null : key)}
                                className={cn(
                                    "flex min-h-11 items-center gap-2 rounded-md border px-2.5 py-2 text-start text-ui outline-none",
                                    "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none sm:min-h-20 sm:flex-col sm:justify-center sm:text-center",
                                    "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:outline-offset-1",
                                    chosen
                                        ? "border-selected-edge bg-selected font-medium text-foreground"
                                        : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                                )}
                                data-testid={`shop-kind-${key}`}
                            >
                                <Icon aria-hidden="true" className={cn("size-4.5 shrink-0", chosen && "text-primary")} />
                                {t(`kind.${key}`)}
                            </button>
                        );
                    })}
                </div>
            </fieldset>

            <fieldset className="grid gap-4" disabled={pending}>
                <div className="grid gap-2">
                    <Label htmlFor="new-shop-name">{t("details.name")}</Label>
                    <Input
                        id="new-shop-name"
                        name="name"
                        value={name}
                        maxLength={60}
                        autoComplete="off"
                        placeholder={t("details.namePlaceholder")}
                        aria-invalid={nameRefused}
                        aria-describedby={nameRefused ? "new-shop-error" : undefined}
                        onChange={(event) => {
                            setName(event.target.value);
                            setAnswered(state);
                            if (slugEdited) return;
                            setAdjusted(null);
                            setSlug(suggestShopSlug(event.target.value));
                        }}
                    />
                </div>
                <div className="grid gap-2">
                    <Label htmlFor="new-shop-slug">{t("details.slug")}</Label>
                    <Input
                        id="new-shop-slug"
                        name="slug"
                        dir="ltr"
                        value={slug}
                        maxLength={40}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellCheck={false}
                        aria-invalid={slugRefused}
                        aria-describedby="new-shop-slug-note"
                        onChange={(event) => {
                            const next = normaliseSlugInput(event.target.value);
                            /** An emptied field goes back to following the name. */
                            setSlugEdited(next !== "");
                            setSlug(next);
                            setAnswered(state);
                        }}
                    />
                    <SlugNoteLine
                        note={slugRefused ? null : note}
                        refusal={slugRefused ? error : null}
                        refusalSuggestions={slugRefused ? (refusal?.suggestions ?? []) : []}
                        onPick={pickSlug}
                    />
                </div>
            </fieldset>

            <SettingRow
                htmlFor="new-shop-samples"
                control={
                    <Switch
                        id="new-shop-samples"
                        checked={samples}
                        disabled={pending}
                        onCheckedChange={setSamples}
                        aria-describedby="new-shop-samples-hint"
                    />
                }
                label={t("samples.label")}
                hint={t("samples.hint")}
            />

            <div className="flex flex-col items-start gap-3">
                {error !== null && !slugRefused && (
                    <p id="new-shop-error" role="alert" className="text-danger text-ui">
                        {error}
                    </p>
                )}
                <Button
                    type="submit"
                    variant="primary"
                    className="max-sm:h-11 max-sm:w-full"
                    isLoading={pending}
                    disabledReason={needsPhone ? t("phone.first") : undefined}
                >
                    {t("details.submit")}
                </Button>
            </div>
        </form>
    );
}

interface SlugNoteLineProps {
    note: SlugNote | null;
    /** The server's refusal of the address just sent, in place of the live note. */
    refusal: string | null;
    refusalSuggestions: string[];
    onPick: (slug: string) => void;
}

/** One line under the address: what it is, whether it is free, and free ones to take when it is not. */
function SlugNoteLine({ note, refusal, refusalSuggestions, onPick }: SlugNoteLineProps) {
    const t = useTranslations("NewShop.slug");
    const suggestions = note?.kind === "refused" ? note.suggestions : refusalSuggestions;
    const line = () => {
        if (refusal !== null) return <span className="text-danger">{refusal}</span>;
        switch (note?.kind) {
            case "checking":
                return t("checking");
            case "available":
                return (
                    <span className="inline-flex items-center gap-1 text-success">
                        <Check aria-hidden="true" className="size-3.5 shrink-0" />
                        {note.adjusted ? t("adjusted") : t("available")}
                    </span>
                );
            case "refused":
                return <span className="text-danger">{t(`reasons.${note.reason}`)}</span>;
            default:
                return t("hint");
        }
    };
    return (
        <div id="new-shop-slug-note" aria-live="polite" className="flex min-h-5 flex-col gap-2 text-meta text-muted-foreground">
            <span>{line()}</span>
            {suggestions.length > 0 && (
                <span className="flex flex-wrap items-center gap-1.5">
                    {t("suggestions")}
                    {suggestions.map((slug) => (
                        <Button
                            key={slug}
                            type="button"
                            variant="outline"
                            size="xs"
                            aria-label={t("use", { slug })}
                            onClick={() => onPick(slug)}
                        >
                            <bdi dir="ltr">{slug}</bdi>
                        </Button>
                    ))}
                </span>
            )}
        </div>
    );
}
