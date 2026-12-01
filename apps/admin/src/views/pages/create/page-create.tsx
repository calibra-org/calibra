"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentType, type SVGProps, useCallback, useId, useMemo, useState } from "react";

import { launchComposer, pageTarget, reserveComposerTab } from "#/components/composer/launch-composer";
import { PageHeader } from "#/components/PageHeader";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import {
    ArrowLeft,
    FileText,
    Info,
    Lock,
    MessageSquare,
    Palette,
    Phone,
    ReceiptText,
    Sparkles,
    Store,
    Truck,
    Undo2,
} from "#/icons";
import { Link, useRouter } from "#/lib/i18n/navigation";
import {
    autoSlug,
    pageErrorCode,
    pageFieldErrors,
    type PageFormField,
    slugBlocksSave,
    type SlugState,
} from "#/lib/pages/page-helpers";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminPagePreset, type PagePresetKey, useCreatePage, usePagePresets } from "#/lib/queries/pages";
import { settledSlug, SlugField } from "#/views/pages/shared/slug-field";

/** One icon per starter page, so the gallery scans by shape as well as by name. */
const PRESET_ICONS: Record<PagePresetKey, ComponentType<SVGProps<SVGSVGElement>>> = {
    blank: FileText,
    about: Store,
    contact: Phone,
    faq: MessageSquare,
    terms: ReceiptText,
    privacy: Lock,
    returns: Undo2,
    shipping: Truck,
    landing: Sparkles,
};

/** The title a preset suggests: its own name for the named pages, nothing for Blank and Landing. */
function suggestedTitle(preset: AdminPagePreset | undefined): string {
    return preset !== undefined && preset.slug !== "" ? preset.title.fa : "";
}

/**
 * Online store → Pages → New page (spec §8 "Create"): pick a starter page, name it (Persian required,
 * English optional) and check its address, then create it as a hidden draft. "Create and design"
 * also opens the new page in the Composer, in a tab reserved on the click so the browser does not
 * treat it as a popup.
 */
export function PageCreate() {
    const t = useTranslations("Pages.create");
    const tp = useTranslations("Pages");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const presets = usePagePresets();
    const create = useCreatePage();
    const ids = { fa: useId(), en: useId() };

    const [presetKey, setPresetKey] = useState<PagePresetKey>("blank");
    const [titleFa, setTitleFa] = useState("");
    const [titleEn, setTitleEn] = useState("");
    const [titleTouched, setTitleTouched] = useState(false);
    const [slug, setSlug] = useState("");
    const [slugTouched, setSlugTouched] = useState(false);
    const [slugCheck, setSlugCheck] = useState<SlugState>({ kind: "empty" });
    const [errors, setErrors] = useState<Partial<Record<PageFormField, string>>>({});
    const [submitted, setSubmitted] = useState(false);
    const [pendingAction, setPendingAction] = useState<"create" | "design" | null>(null);

    const preset = presets.data?.find((item) => item.key === presetKey);
    /** A preset whose short slug is already used falls back to a slug from the title. */
    const presetSlug = preset !== undefined && !preset.exists ? preset.slug : "";
    const derivedSlug = useMemo(() => autoSlug({ fa: titleFa, en: titleEn }, presetSlug), [titleFa, titleEn, presetSlug]);
    const shownSlug = slugTouched ? slug : derivedSlug;

    const choosePreset = (key: PagePresetKey) => {
        setPresetKey(key);
        if (!titleTouched) setTitleFa(suggestedTitle(presets.data?.find((item) => item.key === key)));
    };

    const titleMissing = titleFa.trim().length === 0;
    const blocked = titleMissing || slugBlocksSave(slugCheck) || slugCheck.kind === "checking";
    const composable = presets.data === undefined || presets.data.length > 0;

    const submit = useCallback(
        async (design: boolean) => {
            setSubmitted(true);
            if (blocked || pendingAction !== null) return;
            const tab = design ? reserveComposerTab() : null;
            setPendingAction(design ? "design" : "create");
            try {
                const page = await create.mutateAsync({
                    preset: presetKey,
                    title: { fa: titleFa.trim(), en: titleEn.trim() || null },
                    slug: settledSlug(shownSlug) || null,
                });
                toast.add({ title: t("created"), timeout: 2500, data: { tone: "success" } });
                if (design) {
                    if (tab === null) {
                        toast.add({ title: t("popupBlocked"), timeout: 6000, data: { tone: "warning" } });
                    } else {
                        launchComposer(pageTarget(page.id), locale, tab.name);
                    }
                }
                router.push(`/pages/${page.id}` as never);
            } catch (error) {
                tab?.close();
                const fields = pageFieldErrors(error);
                setErrors(fields);
                if (Object.keys(fields).length > 0) return;
                const code = pageErrorCode(error);
                const title =
                    code === "E_PAGES_LIMIT"
                        ? t("errors.limit")
                        : code === "E_COMPOSER_NOT_COMPOSABLE"
                          ? t("errors.notComposable")
                          : t("errors.failed");
                const detail = proxyErrorMessage(error);
                toast.add({
                    title,
                    description: detail !== title ? detail : undefined,
                    timeout: 5000,
                    data: { tone: "error" },
                });
            } finally {
                setPendingAction(null);
            }
        },
        [blocked, pendingAction, create, presetKey, titleFa, titleEn, shownSlug, t, locale, router],
    );

    return (
        <section className="mx-auto flex w-full max-w-4xl flex-col gap-6">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                actions={
                    <Button variant="ghost" asChild>
                        <Link href={"/pages" as never}>
                            <ArrowLeft className="me-2 size-4 rtl:rotate-180" aria-hidden="true" />
                            {t("back")}
                        </Link>
                    </Button>
                }
            />

            {!composable ? (
                <div role="note" className="flex items-start gap-3 rounded-lg border border-info/30 bg-info/5 px-4 py-3 text-sm">
                    <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
                    <div className="flex flex-col gap-0.5">
                        <span className="font-medium">{tp("notComposable.title")}</span>
                        <span className="text-muted-foreground">{tp("notComposable.body")}</span>
                    </div>
                </div>
            ) : null}

            <Card title={t("presetTitle")} description={t("presetHint")}>
                {presets.isPending ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {Array.from({ length: 9 }, (_, index) => (
                            <Skeleton key={index} className="h-20 rounded-lg" />
                        ))}
                    </div>
                ) : (
                    <RadioGroup
                        value={presetKey}
                        onValueChange={(next) => choosePreset(next as PagePresetKey)}
                        aria-label={t("presetTitle")}
                        disabled={!composable}
                        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
                    >
                        {(presets.data ?? []).map((item) => {
                            const Icon = PRESET_ICONS[item.key] ?? FileText;
                            return (
                                <RadioCard
                                    key={item.key}
                                    value={item.key}
                                    className="items-start"
                                    data-testid={`page-preset-${item.key}`}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                                        <span className="flex items-center gap-2">
                                            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                            <span className="truncate font-medium text-sm">{tp(`presetNames.${item.key}`)}</span>
                                        </span>
                                        <span className="line-clamp-2 text-muted-foreground text-xs">
                                            {t(`presets.${item.key}`)}
                                        </span>
                                        {item.legal || item.exists ? (
                                            <span className="flex flex-wrap gap-1 pt-0.5">
                                                {item.legal ? (
                                                    <Badge variant="outline" className="text-[0.7rem]">
                                                        {t("legalBadge")}
                                                    </Badge>
                                                ) : null}
                                                {item.exists ? (
                                                    <Badge variant="secondary" className="text-[0.7rem]">
                                                        {t("existsBadge")}
                                                    </Badge>
                                                ) : null}
                                            </span>
                                        ) : null}
                                    </span>
                                </RadioCard>
                            );
                        })}
                    </RadioGroup>
                )}
                {preset?.legal ? (
                    <p className="mt-3 flex items-start gap-2 text-muted-foreground text-xs">
                        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        {t("legalHint")}
                    </p>
                ) : null}
            </Card>

            <Card title={t("detailsTitle")}>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="grid content-start gap-2">
                        <Label htmlFor={ids.fa}>{t("titleFa")}</Label>
                        <Input
                            id={ids.fa}
                            dir="rtl"
                            lang="fa"
                            value={titleFa}
                            maxLength={120}
                            disabled={!composable}
                            aria-invalid={(submitted && titleMissing) || errors.titleFa !== undefined || undefined}
                            onChange={(event) => {
                                setTitleTouched(true);
                                setTitleFa(event.target.value);
                            }}
                            data-testid="page-title-fa"
                        />
                        {errors.titleFa !== undefined || (submitted && titleMissing) ? (
                            <span role="alert" className="text-danger text-xs">
                                {errors.titleFa ?? t("titleRequired")}
                            </span>
                        ) : null}
                    </div>
                    <div className="grid content-start gap-2">
                        <Label htmlFor={ids.en}>
                            {t("titleEn")} <span className="font-normal text-muted-foreground">{t("optional")}</span>
                        </Label>
                        <Input
                            id={ids.en}
                            dir="ltr"
                            lang="en"
                            value={titleEn}
                            maxLength={120}
                            disabled={!composable}
                            aria-invalid={errors.titleEn !== undefined || undefined}
                            onChange={(event) => setTitleEn(event.target.value)}
                            data-testid="page-title-en"
                        />
                        <span className={errors.titleEn !== undefined ? "text-danger text-xs" : "text-muted-foreground text-xs"}>
                            {errors.titleEn ?? (titleEn.trim() !== "" ? t("titleEnLiveHint") : t("titleEnHint"))}
                        </span>
                    </div>
                    <div className="md:col-span-2">
                        <SlugField
                            value={shownSlug}
                            onChange={(next) => {
                                setSlugTouched(true);
                                setSlug(next);
                            }}
                            onStateChange={setSlugCheck}
                            serverError={errors.slug}
                            disabled={!composable}
                        />
                    </div>
                </div>
            </Card>

            <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="outline" asChild>
                    <Link href={"/pages" as never}>{t("cancel")}</Link>
                </Button>
                <Button
                    variant="outline"
                    disabled={!composable || (submitted && blocked)}
                    isLoading={pendingAction === "create"}
                    onClick={() => void submit(false)}
                    data-testid="page-create"
                >
                    {t("create")}
                </Button>
                <Button
                    variant="primary"
                    disabled={!composable || (submitted && blocked)}
                    isLoading={pendingAction === "design"}
                    onClick={() => void submit(true)}
                    data-testid="page-create-design"
                >
                    <Palette className="me-2 size-4" aria-hidden="true" />
                    {t("createAndDesign")}
                </Button>
            </div>
        </section>
    );
}
