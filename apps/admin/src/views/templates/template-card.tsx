"use client";

import { useTranslations } from "next-intl";
import Image from "next/image";

import { StatusBadge } from "#/components/StatusBadge";
import { Button, Anchor } from "#/components/ui/button";
import { Check, ExternalLink, Eye, Palette } from "#/icons";
import { Link } from "#/lib/i18n/navigation";
import type { StorefrontTemplate } from "#/lib/queries/storefront-templates";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";

interface TemplateCardProps {
    template: StorefrontTemplate;
    /** The activation for this card is in flight. */
    busy: boolean;
    onActivate: () => void;
}

/**
 * One template: its home-page screenshot, name with the «فعال» pill on the current one, the
 * composable / fixed-layout chip, the pitch and the feature list. The current card offers
 * «مشاهده فروشگاه» (which also clears a preview left on) and, when composable, «طراحی فروشگاه»;
 * the others offer «پیش‌نمایش» (only when previews are allowed) and «فعال‌سازی». All secondary.
 */
export function TemplateCard({ template, busy, onActivate }: TemplateCardProps) {
    const t = useTranslations("Templates");
    const current = template.is_current;

    return (
        <article
            className={cn(
                "flex w-full flex-col overflow-hidden rounded-lg border bg-card",
                current ? "border-selected-edge" : "border-border",
            )}
            aria-current={current ? "true" : undefined}
            data-testid={`template-card-${template.key}`}
        >
            <div className="relative aspect-[8/5] w-full overflow-hidden border-border-subtle border-b bg-inset">
                <Image
                    src={template.preview_image}
                    alt={t("screenshotAlt", { name: template.name })}
                    fill
                    sizes="(min-width: 768px) 36rem, 100vw"
                    className="object-cover object-top"
                />
            </div>
            <div className="flex flex-1 flex-col gap-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-foreground-heading text-heading">{template.name}</h2>
                    {current ? <StatusBadge tone="success">{t("active")}</StatusBadge> : null}
                    <span className="inline-flex h-5 items-center rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground">
                        {template.composable ? t("composable") : t("fixedLayout")}
                    </span>
                </div>
                <p className="text-body text-muted-foreground">{template.pitch}</p>
                <ul className="flex flex-col gap-1.5 text-ui">
                    {template.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2">
                            <Check className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span>{feature}</span>
                        </li>
                    ))}
                </ul>
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                    {current ? (
                        <>
                            {template.composable ? (
                                <Button size="sm" variant="secondary" render={<Link href={routes.design.generate()} />}>
                                    <Palette aria-hidden="true" />
                                    {t("customize")}
                                </Button>
                            ) : null}
                            {template.preview_url !== null ? (
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    render={<Anchor href={template.preview_url} target="_blank" rel="noopener noreferrer" />}
                                >
                                    <ExternalLink aria-hidden="true" />
                                    {t("viewShop")}
                                </Button>
                            ) : null}
                        </>
                    ) : (
                        <>
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={onActivate}
                                isLoading={busy}
                                data-testid={`template-activate-${template.key}`}
                            >
                                {t("activate")}
                            </Button>
                            {template.preview_url !== null ? (
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    render={<Anchor href={template.preview_url} target="_blank" rel="noopener noreferrer" />}
                                >
                                    <Eye aria-hidden="true" />
                                    {t("preview")}
                                </Button>
                            ) : null}
                        </>
                    )}
                </div>
            </div>
        </article>
    );
}
