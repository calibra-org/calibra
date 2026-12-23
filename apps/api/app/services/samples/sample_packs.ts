import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import type { ShopKind } from "#services/samples/sample_kinds";

export interface SamplePackProduct {
    slug: string;
    photo: string;
    name: string;
    description: string;
    price_toman: number;
    sale_price_toman?: number;
    featured?: boolean;
}

export interface SamplePackCategory {
    slug: string;
    name: string;
    products: SamplePackProduct[];
}

export interface SamplePack {
    key: ShopKind;
    label: string;
    categories: SamplePackCategory[];
}

export interface SamplePhotoFile {
    width: number;
    height: number;
    size: number;
}

/** One of the nine banners of a kind (`banners.json`): its place on the starter home and the copy drawn over it. */
export interface SampleBanner {
    slot: "hero" | "pair" | "tile";
    /** The pack's category it opens, by position; `null` opens the whole catalogue. */
    category: number | null;
    title: string;
    subtitle?: string;
}

/** A banner's file, and the phone's own art of a hero. */
export interface SampleBannerFile extends SamplePhotoFile {
    phone?: SamplePhotoFile;
}

/** The four files of the media pipeline, by variant name (`original` is the row's own file). */
export const SAMPLE_PHOTO_VARIANTS = ["original", "large", "medium", "thumbnail"] as const;
export type SamplePhotoVariant = (typeof SAMPLE_PHOTO_VARIANTS)[number];
export type SamplePhoto = Record<SamplePhotoVariant, SamplePhotoFile>;

/** `resources/samples/<file>`, resolved from this module (the same layout in source and build). */
function resourcePath(file: string): string {
    return fileURLToPath(new URL(`../../../resources/samples/${file}`, import.meta.url));
}

let packs: Promise<{ version: number; kinds: SamplePack[] }> | null = null;
let photos: Promise<Record<string, SamplePhoto>> | null = null;
let digest: Promise<string> | null = null;
let banners: Promise<Record<ShopKind, SampleBanner[]>> | null = null;
let bannerFiles: Promise<Record<ShopKind, SampleBannerFile[]>> | null = null;
let bannersDigest: Promise<string> | null = null;

const digestOf = async (file: string) =>
    createHash("sha256")
        .update(await readFile(resourcePath(file), "utf8"))
        .digest("hex")
        .slice(0, 12);

/** The committed packs, read once per process. */
export function samplePacks(): Promise<{ version: number; kinds: SamplePack[] }> {
    packs ??= readFile(resourcePath("packs.json"), "utf8").then((text) => JSON.parse(text));
    return packs;
}

/** Sizes of every photo file, so a seeded media row needs no probing. */
export function samplePhotos(): Promise<Record<string, SamplePhoto>> {
    photos ??= readFile(resourcePath("photos.json"), "utf8").then((text) => JSON.parse(text));
    return photos;
}

/** Names one set of photos: any file that changes changes its size in `photos.json`, so new photos get new keys. */
export function samplePhotosDigest(): Promise<string> {
    digest ??= digestOf("photos.json");
    return digest;
}

export async function samplePack(kind: ShopKind): Promise<{ version: number; pack: SamplePack }> {
    const { version, kinds } = await samplePacks();
    const pack = kinds.find((row) => row.key === kind);
    if (!pack) throw new Error(`no sample pack for shop kind ${kind}`);
    return { version, pack };
}

/** The bytes of one file of a photo. */
export function samplePhotoBytes(photo: string, variant: SamplePhotoVariant): Promise<Buffer> {
    return readFile(resourcePath(`photos/${photo}${variant === "original" ? "" : `-${variant}`}.webp`));
}

/** A kind's banners with their files, in the order of `banners.json`. */
export async function sampleBanners(kind: ShopKind): Promise<Array<SampleBanner & { file: SampleBannerFile }>> {
    banners ??= readFile(resourcePath("banners.json"), "utf8").then((text) => JSON.parse(text));
    bannerFiles ??= readFile(resourcePath("banner-files.json"), "utf8").then((text) => JSON.parse(text));
    const files = (await bannerFiles)[kind];
    return (await banners)[kind].map((banner, index) => ({ ...banner, file: files[index]! }));
}

/** Names one set of banners, like {@link samplePhotosDigest}; apart from the photos', so new art uploads only itself. */
export function sampleBannersDigest(): Promise<string> {
    bannersDigest ??= digestOf("banner-files.json");
    return bannersDigest;
}

/** The bytes of a banner; `name` is its number, with `-phone` for the phone's art. */
export function sampleBannerBytes(kind: ShopKind, name: string): Promise<Buffer> {
    return readFile(resourcePath(`banners/${kind}/${name}.webp`));
}
