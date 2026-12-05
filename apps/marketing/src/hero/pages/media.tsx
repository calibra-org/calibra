import type { ReactNode } from "react";

import type { PageGlyph } from "#/icons/page-glyphs";

import { Btn, Icon, IsolatedText, num, Page, PageHeader, Primary, Search, Segmented, SelectChip } from "./kit";

/**
 * «رسانه‌ها» (`views/media/media-view.tsx`): one card with the folder rail (all, unfiled, the smart
 * groups, the folders), the toolbar and the square tile grid. The demo ships no photos, so every
 * tile is the file placeholder with its name, as an unopened library looks before its first upload
 * finishes processing; the counts tell the rest.
 */

const RAIL_TOP: readonly (readonly [PageGlyph, string, number])[] = [
    ["layoutGrid", "همهٔ رسانه‌ها", 312],
    ["inbox", "بدون پوشه", 41],
];

const GROUPS: readonly (readonly [PageGlyph, string, number])[] = [
    ["package", "محصولات", 228],
    ["folderTree", "دسته‌بندی‌ها", 14],
    ["badgeCheck", "برندها", 10],
    ["layers", "مجموعه‌ها", 6],
    ["image", "بنرها", 9],
    ["palette", "طراحی فروشگاه", 12],
    ["fileText", "صفحه‌ها", 5],
    ["imageOff", "استفاده‌نشده", 17],
];

const FOLDERS: readonly (readonly [string, number])[] = [
    ["عکس محصولات", 196],
    ["بنرهای کمپین", 22],
];

/** The library's files, newest first, with the photo each one shows (`null`: no preview). */
const FILES = [
    ["iphone-17-pro-orange.webp", "phone"],
    ["iphone-17-pro-camera.webp", "phone-camera"],
    ["airpods-4-case.webp", "earbuds"],
    ["aspire-lite-15.webp", "laptop"],
    ["redmi-watch-5.webp", "watch"],
    ["anker-45w.webp", "charger"],
    ["ipad-2025-blue.webp", "tablet"],
    ["iphone-16-black.webp", "iphone"],
    ["yalda-banner.webp", null],
    ["logitech-m185.webp", "mouse"],
    ["warranty-guide.pdf", null],
    ["lg-24u411a.webp", "monitor"],
] as const;

function RailRow({ icon, label, count, active = false }: { icon: PageGlyph; label: string; count: number; active?: boolean }) {
    return (
        <span
            className={`flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-start transition-colors duration-150 hover:duration-0 ${
                active ? "bg-selected font-medium" : "hover:bg-accent"
            }`}
        >
            <Icon name={icon} className={`size-4 ${active ? "text-foreground" : "text-muted-foreground"}`} />
            <span className="flex-1 truncate">{label}</span>
            <span className="shrink-0 text-meta text-muted-foreground tabular-nums">{num(count)}</span>
        </span>
    );
}

function Section({ title, action, children }: { title?: string; action?: boolean; children: ReactNode }) {
    return (
        <div className="flex flex-col">
            {title !== undefined && (
                <div className="flex h-7 items-center gap-2 px-2">
                    <span className="flex-1 font-medium text-meta text-muted-foreground">{title}</span>
                    {action === true && (
                        <Btn variant="ghost" size="icon-xs" icon="folderPlus" className="text-muted-foreground" />
                    )}
                </div>
            )}
            {children}
        </div>
    );
}

export default function MediaPage() {
    return (
        <Page>
            <PageHeader title="رسانه‌ها" subtitle={`${num(312)} پرونده · ${num(298)} تصویر · ${num(14)} فایل دیگر`}>
                <Primary icon="upload">افزودن رسانه</Primary>
            </PageHeader>
            <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-card">
                <div className="w-60 shrink-0 overflow-hidden border-border-subtle border-e p-2">
                    <div className="flex min-h-0 flex-col gap-4 text-ui">
                        <Section>
                            {RAIL_TOP.map(([icon, label, count], index) => (
                                <RailRow key={label} icon={icon} label={label} count={count} active={index === 0} />
                            ))}
                        </Section>
                        <Section title="گروه‌های هوشمند">
                            {GROUPS.map(([icon, label, count]) => (
                                <RailRow key={label} icon={icon} label={label} count={count} />
                            ))}
                        </Section>
                        <Section title="پوشه‌ها" action>
                            {FOLDERS.map(([label, count]) => (
                                <RailRow key={label} icon="folder" label={label} count={count} />
                            ))}
                        </Section>
                    </div>
                </div>
                <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3">
                    <div className="flex shrink-0 items-center gap-2">
                        <Btn variant="ghost" size="icon-sm" icon="panelLeft" className="text-muted-foreground" />
                        <Search placeholder="جست‌وجو در نام، عنوان یا متن جایگزین" width="w-64" />
                        <SelectChip icon="filter" label="همهٔ رسانه‌ها" width="w-36" />
                        <SelectChip icon="calendar" label="همهٔ تاریخ‌ها" width="w-36" />
                        <SelectChip icon="arrowUpDown" label="جدیدترین" width="w-32" />
                        <span className="ms-auto flex items-center gap-2">
                            <Btn size="icon-sm" icon="squareCheck" />
                            <Segmented
                                items={[
                                    <Icon key="grid" name="layoutGrid" className="size-4" />,
                                    <Icon key="list" name="list" className="size-4" />,
                                ]}
                            />
                        </span>
                    </div>
                    <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-4 gap-3 overflow-hidden xl:grid-cols-5">
                        {FILES.map(([file, art], index) => (
                            <span
                                key={file}
                                className="relative flex aspect-square w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border border-border bg-inset p-3 transition-colors duration-150 hover:border-border-strong hover:duration-0"
                            >
                                {art === null ? (
                                    <>
                                        <Icon name={file.endsWith(".pdf") ? "fileText" : "image"} className="size-8 text-faint" />
                                        <span
                                            dir="ltr"
                                            className="line-clamp-2 max-w-full break-all text-center text-meta text-muted-foreground"
                                        >
                                            <IsolatedText text={file} />
                                        </span>
                                    </>
                                ) : (
                                    // oxlint-disable-next-line nextjs/no-img-element -- a decorative tile inside an inert mock; next/image's loader adds bytes for no visible gain
                                    <img
                                        src={`/art/products/${art}.webp`}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                        className="absolute inset-0 size-full object-cover"
                                    />
                                )}
                                {index === 8 && (
                                    <span className="absolute start-2 top-2 rounded-full border border-border bg-card px-2 py-0.5 text-micro text-muted-foreground">
                                        استفاده‌نشده
                                    </span>
                                )}
                            </span>
                        ))}
                    </div>
                </div>
            </div>
        </Page>
    );
}
