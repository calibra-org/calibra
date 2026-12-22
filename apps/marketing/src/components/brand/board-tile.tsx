import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { brandFile } from "#/content/brand";
import { cn } from "#/lib/cn";
import { plainTags } from "#/lib/i18n/rich";

const FORMATS = ["svg", "png"] as const;

/** `wash` is the sheet's pale violet, `plain` its grey; `ink` and `night` are dark, so their text is light. */
type Tone = "wash" | "plain" | "ink" | "light" | "night";

const TONES: Record<Tone, string> = {
    wash: "bg-(image:--mk-brand-wash) text-foreground",
    plain: "bg-mk-brand-cloud text-foreground",
    ink: "bg-mk-brand-ink text-on-scrim",
    light: "bg-mk-brand-cloud bg-cover bg-bottom text-foreground",
    night: "bg-mk-brand-ink bg-cover bg-bottom text-on-scrim",
};

interface BoardTileProps {
    label: string;
    tone?: Tone;
    /** A drawing from `public/brand` that fills the tile behind its content. */
    backdrop?: string;
    /** The file this tile offers, without its extension; none when it shows no single file. */
    file?: string;
    className?: string;
    children: ReactNode;
}

/** One tile of the brand board: its label at the top, the drawing in the middle, its downloads at the foot. */
export async function BoardTile({ label, tone = "wash", backdrop, file, className, children }: BoardTileProps) {
    const t = await getTranslations("brandPage");
    return (
        <section
            aria-label={label}
            className={cn("flex min-w-0 flex-col rounded-xl p-5 max-md:p-4", TONES[tone], className)}
            style={backdrop ? { backgroundImage: `url(${brandFile(backdrop)})` } : undefined}
        >
            <h2 className="text-mk-caption">{label}</h2>
            <div className="grid flex-1 place-items-center py-4">{children}</div>
            {file ? (
                <p className="flex gap-4">
                    {FORMATS.map((format) => (
                        <a
                            key={format}
                            href={brandFile(`${file}.${format}`)}
                            download
                            aria-label={t.markup("download", { ...plainTags, name: label, format: format.toUpperCase() })}
                            className="rounded-sm py-1 text-mk-caption underline decoration-1 underline-offset-4 mk-focus-ring mk-hover:decoration-2"
                        >
                            <bdi lang="en" dir="ltr">
                                {format.toUpperCase()}
                            </bdi>
                        </a>
                    ))}
                </p>
            ) : null}
        </section>
    );
}
