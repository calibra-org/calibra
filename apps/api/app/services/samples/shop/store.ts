import drive from "@adonisjs/drive/services/main";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

import { MEDIA_DISK, SHARED_SAMPLES_PREFIX } from "#services/media_storage";
import type { ShopKind } from "#services/samples/sample_kinds";
import { SNAPSHOT_FORMAT, type SampleShopSnapshot } from "#services/samples/shop/snapshot";

/**
 * Where the sample shops live: the media bucket, next to the pictures their rows point at, because a
 * shop's rows are of no use without them. `current.json` names the snapshot in force and is written last.
 */
const folderOf = (kind: ShopKind) => `${SHARED_SAMPLES_PREFIX}shops/${kind}/`;
const pointerOf = (kind: ShopKind) => `${folderOf(kind)}current.json`;
const snapshotKey = (kind: ShopKind, digest: string) => `${folderOf(kind)}shop-${digest}.json.gz`;

/** The key of one picture of a sample shop. */
export const shopFileKey = (kind: ShopKind, name: string) => `${folderOf(kind)}files/${name}`;

/** Parsed snapshots this process has read, by kind; one per kind, the last one in force. */
const loaded = new Map<ShopKind, { digest: string; snapshot: Promise<SampleShopSnapshot> }>();

interface Pointer {
    format: number;
    digest: string;
}

/** The snapshot a new shop of `kind` is copied from, or `null` when this bucket has none (or an older format). */
export async function sampleShop(kind: ShopKind): Promise<{ digest: string; snapshot: SampleShopSnapshot } | null> {
    const disk = drive.use(MEDIA_DISK);
    if (!(await disk.exists(pointerOf(kind)))) return null;
    const pointer = JSON.parse(await disk.get(pointerOf(kind))) as Pointer;
    if (pointer.format !== SNAPSHOT_FORMAT) return null;
    let entry = loaded.get(kind);
    if (entry?.digest !== pointer.digest) {
        const snapshot = disk
            .getBytes(snapshotKey(kind, pointer.digest))
            .then((bytes) => JSON.parse(gunzipSync(bytes).toString("utf8")) as SampleShopSnapshot);
        entry = { digest: pointer.digest, snapshot };
        loaded.set(kind, entry);
        snapshot.catch(() => loaded.delete(kind));
    }
    return { digest: pointer.digest, snapshot: await entry.snapshot };
}

/** Puts a snapshot in force. Its pictures must be in the bucket already. */
export async function publishSampleShop(
    kind: ShopKind,
    snapshot: SampleShopSnapshot,
): Promise<{ digest: string; bytes: number }> {
    const text = JSON.stringify(snapshot);
    const digest = createHash("sha256").update(text).digest("hex").slice(0, 12);
    const packed = gzipSync(text);
    const disk = drive.use(MEDIA_DISK);
    await disk.put(snapshotKey(kind, digest), packed, { contentType: "application/gzip", visibility: "private" });
    const pointer: Pointer = { format: snapshot.format, digest };
    await disk.put(pointerOf(kind), JSON.stringify(pointer), { contentType: "application/json", visibility: "private" });
    return { digest, bytes: packed.length };
}
