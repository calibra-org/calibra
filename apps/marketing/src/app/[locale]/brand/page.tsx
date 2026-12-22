import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { type CSSProperties, Fragment, type ReactNode } from "react";

import { BoardTile } from "#/components/brand/board-tile";
import { CopyColour } from "#/components/brand/copy-colour";
import { ButtonLink } from "#/components/cta/button";
import { Container } from "#/components/layout/container";
import { brandArchive, brandFile, brandPalette } from "#/content/brand";
import { Download, X } from "#/icons";
import { anchors } from "#/lib/anchors";
import { richTags } from "#/lib/i18n/rich";
import { type MarketingLocale, routing } from "#/lib/i18n/routing";
import { canonical } from "#/lib/metadata";
import { routes } from "#/lib/routes";

export const ensureStatic = "navigation";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations({ locale: routing.defaultLocale, namespace: "brandPage" });
    return { title: t("metaTitle"), description: t("metaDescription"), ...canonical(routes.brand.generate()) };
}

/** What the mark is made of, in the order the board adds them up. */
const INGREDIENTS = ["triangle", "ray", "re"] as const;

const VALUES = ["commerce", "growth", "independence"] as const;

const SMALL_SIZES = [48, 32, 16] as const;

/** What not to do, each shown on the logo itself. */
const DONTS: { key: "stretch" | "recolour" | "contrast" | "rotate"; file: string; dark?: boolean; style?: CSSProperties }[] = [
    { key: "stretch", file: "raayti-logo", style: { transform: "scale(1, 2.1)" } },
    { key: "recolour", file: "raayti-logo", style: { filter: "hue-rotate(120deg)" } },
    { key: "contrast", file: "raayti-logo-black", dark: true },
    { key: "rotate", file: "raayti-logo", style: { transform: "rotate(-14deg)" } },
];

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
    return (
        <section aria-labelledby={id} className="mt-24 max-lg:mt-18 max-md:mt-14">
            <h2 id={id} className="font-display text-mk-display-3 text-foreground-heading">
                {title}
            </h2>
            <div className="mt-8 max-md:mt-6">{children}</div>
        </section>
    );
}

/** The «+» and «=» between the ingredients. */
function Sign({ children }: { children: ReactNode }) {
    return (
        <span aria-hidden className="mt-3 text-mk-title font-normal text-muted-foreground max-md:mt-1">
            {children}
        </span>
    );
}

/** A decorative drawing from `public/brand`; its meaning is in the text beside it. */
function Drawing({ file, className, style, width }: { file: string; className?: string; style?: CSSProperties; width?: number }) {
    /* oxlint-disable-next-line nextjs/no-img-element -- a static SVG from public/, nothing for next/image to resize */
    return <img src={brandFile(`${file}.svg`)} alt="" width={width} className={className} style={style} />;
}

/**
 * «برند رایتی»: the owner's brand sheet as a live board (the dark panel, the idea, every logo version
 * with its downloads, the palette, the lit sign), mirrored for right to left; then the two typefaces
 * and the usage rules. Everything drawn here is a file in `public/brand`, written by
 * `scripts/render-brand.mjs`.
 */
export default async function BrandPage({ params }: { params: Promise<{ locale: MarketingLocale }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("brandPage");
    return (
        <main
            id={anchors.main}
            className="pt-[calc(var(--mk-header-h)+72px)] pb-32 max-md:pt-[calc(var(--mk-header-h)+40px)] max-md:pb-16"
        >
            <Container>
                <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
                    <div className="max-w-[40rem]">
                        <h1 className="font-display text-mk-display-2 text-foreground-heading">{t("title")}</h1>
                        <p className="mt-4 text-mk-lede text-muted-foreground">{t("lead")}</p>
                    </div>
                    <ButtonLink href={brandArchive} download>
                        <Download aria-hidden />
                        {t("downloadAll")}
                    </ButtonLink>
                </div>

                <div className="mt-10 grid grid-cols-[minmax(0,4fr)_minmax(0,7fr)] gap-3 max-lg:grid-cols-1 max-md:mt-8">
                    <section
                        aria-label={t("tiles.hero")}
                        className="flex flex-col items-center justify-center gap-9 rounded-xl bg-mk-brand-ink bg-cover bg-bottom p-8 pb-32 max-lg:min-h-[36rem] max-md:min-h-[28rem] max-md:gap-7 max-md:pb-24"
                        style={{ backgroundImage: `url(${brandFile("board-night.svg")})` }}
                    >
                        <Drawing
                            file="raayti-mark"
                            className="h-auto w-72 max-md:w-44"
                            style={{ filter: "drop-shadow(0 0 34px rgb(139 92 246 / .6))" }}
                        />
                        <div className="flex items-center gap-6 max-md:gap-4" dir="ltr">
                            <Drawing file="raayti-wordmark-en-white" className="h-14 w-auto max-md:h-10" />
                            <span aria-hidden className="h-12 w-px bg-on-scrim opacity-40" />
                            <Drawing file="raayti-wordmark-fa-white" className="h-14 w-auto max-md:h-10" />
                        </div>
                        <p className="text-mk-body text-on-scrim">{t("tagline")}</p>
                    </section>

                    <div className="flex min-w-0 flex-col gap-3">
                        <BoardTile label={t("idea.title")}>
                            <div className="flex w-full items-center gap-8 max-md:flex-col max-md:gap-5">
                                <div className="flex flex-1 items-start justify-between gap-2 max-md:w-full">
                                    {INGREDIENTS.map((part, index) => (
                                        <Fragment key={part}>
                                            {index > 0 ? <Sign>+</Sign> : null}
                                            <div className="flex flex-col items-center text-center">
                                                <Drawing file={`board-${part}`} className="h-14 w-auto max-md:h-10" />
                                                <span className="mt-2 text-mk-caption text-foreground">{t(`idea.${part}`)}</span>
                                                <span className="text-mk-caption text-muted-foreground">
                                                    {t(`idea.${part}Body`)}
                                                </span>
                                            </div>
                                        </Fragment>
                                    ))}
                                    <Sign>=</Sign>
                                    <Drawing file="raayti-mark" className="h-16 w-auto max-md:h-10" />
                                </div>
                                <p className="w-64 border-s border-border ps-6 text-mk-small text-foreground max-md:w-full max-md:border-s-0 max-md:ps-0">
                                    {t("idea.body")}
                                </p>
                            </div>
                        </BoardTile>
                        <div className="grid flex-1 grid-cols-[2fr_3fr_3fr] gap-3 max-md:grid-cols-1">
                            <BoardTile label={t("tiles.mark")} file="raayti-mark">
                                <Drawing file="raayti-mark" className="h-24 w-auto" />
                            </BoardTile>
                            <BoardTile label={t("tiles.wordmarkFa")} file="raayti-wordmark-fa">
                                <Drawing file="raayti-wordmark-fa" className="h-20 w-auto" />
                            </BoardTile>
                            <BoardTile label={t("tiles.wordmarkEn")} file="raayti-wordmark-en">
                                <Drawing file="raayti-wordmark-en" className="h-auto w-56 max-w-full" />
                            </BoardTile>
                        </div>
                        <div className="grid flex-1 grid-cols-[3fr_1fr_1fr] gap-3 max-md:grid-cols-2">
                            <BoardTile label={t("tiles.logo")} file="raayti-logo" className="max-md:col-span-2">
                                <Drawing file="raayti-logo" className="h-auto w-[26rem] max-w-full" />
                            </BoardTile>
                            <BoardTile label={t("tiles.appIcon")} file="raayti-app-icon">
                                <Drawing file="raayti-app-icon" className="h-auto w-24 max-w-full" />
                            </BoardTile>
                            <BoardTile label={t("tiles.favicon")} file="raayti-mark-small">
                                <span className="grid size-16 place-items-center rounded-xl bg-card shadow-mk-float">
                                    <Drawing file="raayti-mark-small" width={40} />
                                </span>
                            </BoardTile>
                        </div>
                        <div className="grid flex-1 grid-cols-2 gap-3 max-md:grid-cols-1">
                            <BoardTile label={t("tiles.light")} tone="light" backdrop="board-light.svg" file="raayti-logo">
                                <Drawing file="raayti-logo" className="h-auto w-80 max-w-full" />
                            </BoardTile>
                            <BoardTile label={t("tiles.dark")} tone="night" backdrop="board-dark.svg" file="raayti-logo-on-dark">
                                <Drawing file="raayti-logo-on-dark" className="h-auto w-80 max-w-full" />
                            </BoardTile>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
                        <BoardTile label={t("tiles.black")} tone="plain" file="raayti-logo-black">
                            <Drawing file="raayti-logo-black" className="h-auto w-52 max-w-full" />
                        </BoardTile>
                        <BoardTile label={t("tiles.white")} tone="ink" file="raayti-logo-white">
                            <Drawing file="raayti-logo-white" className="h-auto w-52 max-w-full" />
                        </BoardTile>
                    </div>
                    <div className="grid grid-cols-[3fr_2fr] gap-3 max-md:grid-cols-1">
                        <BoardTile label={t("tiles.palette")}>
                            <ul className="grid w-full grid-cols-6 gap-3 max-md:grid-cols-3">
                                {brandPalette.map(({ key, hex }) => (
                                    <li key={key}>
                                        <CopyColour
                                            hex={hex}
                                            label={t(`colours.${key}`)}
                                            copyLabel={t("colours.copy", { name: t(`colours.${key}`) })}
                                            copiedLabel={t("colours.copied")}
                                        />
                                    </li>
                                ))}
                            </ul>
                        </BoardTile>
                        <div
                            role="img"
                            aria-label={t("tiles.sign")}
                            className="min-h-44 rounded-xl bg-mk-brand-ink bg-cover bg-center"
                            style={{ backgroundImage: `url(${brandFile("board-sign.svg")})` }}
                        />
                    </div>
                </div>
                <div className="mt-6 flex flex-wrap items-center justify-between gap-x-10 gap-y-3 text-mk-small text-muted-foreground">
                    <p className="flex items-center gap-5">
                        <Drawing file="raayti-logo-black" className="h-6 w-auto" />
                        <span className="border-s border-border-strong ps-5">{t("boardTitle")}</span>
                    </p>
                    <ul className="flex gap-6">
                        {VALUES.map((value) => (
                            <li key={value}>{t(`values.${value}`)}</li>
                        ))}
                    </ul>
                </div>

                <Block id="brand-type" title={t("type.title")}>
                    <div className="grid grid-cols-2 gap-6 max-md:grid-cols-1 max-md:gap-4">
                        <div className="rounded-xl border border-border bg-card p-8 max-md:p-5">
                            <h3 className="text-mk-label text-faint">{t("type.display")}</h3>
                            <p className="mt-4 font-display text-mk-display-2 text-foreground-heading">
                                {t("type.displaySample")}
                            </p>
                        </div>
                        <div className="rounded-xl border border-border bg-card p-8 max-md:p-5">
                            <h3 className="text-mk-label text-faint">{t("type.text")}</h3>
                            <p className="mt-4 text-mk-lede text-foreground">{t("type.textSample")}</p>
                        </div>
                    </div>
                </Block>

                <Block id="brand-usage" title={t("usage.title")}>
                    <div className="grid grid-cols-2 gap-6 max-md:grid-cols-1 max-md:gap-4">
                        <div className="flex flex-col gap-6 rounded-xl border border-border bg-card p-8 max-md:p-5">
                            <div className="grid h-40 place-items-center">
                                <span className="border border-dashed border-border-strong p-4">
                                    <Drawing file="raayti-logo" className="block h-16 w-auto max-md:h-auto max-md:w-52" />
                                </span>
                            </div>
                            <div>
                                <h3 className="text-mk-title-sm text-foreground-heading">{t("usage.space")}</h3>
                                <p className="text-mk-body text-muted-foreground">{t("usage.spaceBody")}</p>
                            </div>
                        </div>
                        <div className="flex flex-col gap-6 rounded-xl border border-border bg-card p-8 max-md:p-5">
                            <div className="grid h-40 place-items-center">
                                <Drawing file="raayti-logo" className="h-6 w-auto" />
                            </div>
                            <div>
                                <h3 className="text-mk-title-sm text-foreground-heading">{t("usage.size")}</h3>
                                <p className="text-mk-body text-muted-foreground">{t("usage.sizeBody")}</p>
                            </div>
                        </div>
                    </div>
                    <div className="mt-6 flex items-center gap-10 rounded-xl border border-border bg-card p-8 max-md:mt-4 max-md:flex-col max-md:items-start max-md:gap-6 max-md:p-5">
                        <div className="flex shrink-0 items-end gap-8">
                            {SMALL_SIZES.map((size) => (
                                <Drawing key={size} file="raayti-mark-small" width={size} />
                            ))}
                        </div>
                        <div>
                            <h3 className="text-mk-title-sm text-foreground-heading">{t("usage.small")}</h3>
                            <p className="text-mk-body text-muted-foreground">{t("usage.smallBody")}</p>
                            <p className="mt-1 text-mk-body text-muted-foreground">{t.rich("colours.note", richTags)}</p>
                        </div>
                    </div>
                    <h3 className="mt-10 text-mk-title text-foreground-heading">{t("usage.dont")}</h3>
                    <ul className="mt-5 grid grid-cols-4 gap-6 max-lg:grid-cols-2 max-md:gap-4">
                        {DONTS.map(({ key, file, dark, style }) => (
                            <li key={key} className="flex flex-col gap-3">
                                <span
                                    className={`grid h-40 place-items-center overflow-hidden rounded-xl border border-border p-6 max-md:h-32 max-md:p-4 ${dark ? "bg-mk-brand-ink" : "bg-card"}`}
                                >
                                    <Drawing file={file} className="h-auto w-44 max-w-full" style={style} />
                                </span>
                                <span className="flex items-start gap-2 text-mk-small text-foreground">
                                    <X aria-hidden className="mt-1 size-4 shrink-0 text-danger" />
                                    {t(`usage.${key}`)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </Block>
            </Container>
        </main>
    );
}
