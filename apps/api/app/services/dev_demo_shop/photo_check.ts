import sharp from "sharp";

/** Side of the sample a photo is judged on. */
const SIDE = 96;
/** Pixels in from the edge that count as the ground around the product. */
const EDGE = 4;
/** A ground pixel at least this light, with its channels this close, is plain. */
const LIGHT = 232;
const SPREAD = 14;
/** Share of the edge that must be plain: a badge, a strip of text or a room scene in it fails. */
const PLAIN_EDGE = 0.93;
/** Share of the whole picture the product covers, between a speck and a full-bleed crop. */
const COVER = { min: 0.08, max: 0.9 };
const MIN_WIDTH = 600;
/** Side of a top corner, and the pixels in both that make a badge. */
const CORNER = 18;
const MARKED_PIXELS = 12;

/** LOCAL-DEV ONLY. Whether a photo shows one product, sharp, on a plain light ground. */
export async function isCleanPhoto(file: string, plainTopCorners = false): Promise<boolean> {
    try {
        const image = sharp(file);
        const { width = 0, height = 0 } = await image.metadata();
        if (Math.min(width, height) < MIN_WIDTH) return false;
        const { data } = await image
            .flatten({ background: "#fff" })
            .resize(SIDE, SIDE, { fit: "contain", background: "#fff" })
            .removeAlpha()
            .toColourspace("srgb")
            .raw()
            .toBuffer({ resolveWithObject: true });
        let edge = 0;
        let plainEdge = 0;
        let plain = 0;
        let marked = 0;
        for (let y = 0; y < SIDE; y += 1) {
            for (let x = 0; x < SIDE; x += 1) {
                const at = (y * SIDE + x) * 3;
                const channels = [data[at]!, data[at + 1]!, data[at + 2]!];
                const low = Math.min(...channels);
                const isPlain = low >= LIGHT && Math.max(...channels) - low <= SPREAD;
                if (isPlain) plain += 1;
                else if (y < CORNER && (x < CORNER || x >= SIDE - CORNER)) marked += 1;
                if (x < EDGE || y < EDGE || x >= SIDE - EDGE || y >= SIDE - EDGE) {
                    edge += 1;
                    if (isPlain) plainEdge += 1;
                }
            }
        }
        if (plainTopCorners && marked > MARKED_PIXELS) return false;
        const cover = 1 - plain / (SIDE * SIDE);
        return plainEdge / edge >= PLAIN_EDGE && cover >= COVER.min && cover <= COVER.max;
    } catch {
        return false;
    }
}

/** The first of `urls` whose file is a clean photo, fetched one at a time, or `null`. */
export async function firstCleanPhoto(
    urls: string[],
    fetchFile: (url: string) => Promise<string | null>,
    plainTopCorners = false,
): Promise<string | null> {
    for (const url of urls) {
        const file = await fetchFile(url);
        if (file && (await isCleanPhoto(file, plainTopCorners))) return url;
    }
    return null;
}

/** A 256-bit difference hash of a photo: near-identical pictures differ in a few bits. */
export async function photoHash(file: string): Promise<bigint | null> {
    try {
        const { data } = await sharp(file)
            .flatten({ background: "#fff" })
            .greyscale()
            .resize(17, 16, { fit: "fill" })
            .raw()
            .toBuffer({ resolveWithObject: true });
        let hash = 0n;
        for (let y = 0; y < 16; y += 1) {
            for (let x = 0; x < 16; x += 1) {
                hash = (hash << 1n) | (data[y * 17 + x]! > data[y * 17 + x + 1]! + 2 ? 1n : 0n);
            }
        }
        return hash;
    } catch {
        return null;
    }
}

/** Whether two {@link photoHash}es are of the same product in the same pose. */
export function looksLike(left: bigint, right: bigint): boolean {
    let bits = left ^ right;
    let distance = 0;
    while (bits > 0n) {
        distance += Number(bits & 1n);
        bits >>= 1n;
    }
    return distance <= 14;
}
