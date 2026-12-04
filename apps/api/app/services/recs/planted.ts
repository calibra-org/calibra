import type { Basket } from "#services/recs/cooccurrence";

/**
 * The planted-structure generator (`docs/recommendations-reference.md`). Spin data is synthetic and has no
 * real co-view structure, so this plants clusters of co-viewed products inside noise, with known
 * answers. Each planted pair is viewed together by at least 3 distinct visitors; each single-visitor
 * control pair is one visitor repeating the same two products across many visits. The pipeline must
 * recover the planted pairs and never return a control pair. It tests the pipeline, not the quality.
 *
 * Pure and seeded: the same options always produce the same baskets.
 */

export interface PlantOptions {
    seed?: number;
    /** Products in the catalog (ids 1..products, or offset by `firstId`). */
    products?: number;
    firstId?: number;
    /** Planted clusters and their size. */
    clusters?: number;
    clusterSize?: number;
    /** Distinct visitors who view each cluster together (≥ 3 for the support gate). */
    visitorsPerCluster?: number;
    /** Visits of random noise (2–4 random products each, each by a new visitor). */
    noiseVisits?: number;
    /** Single-visitor control pairs, each repeated by its one visitor this many times. */
    controlPairs?: number;
    controlRepeats?: number;
}

export interface PlantedData {
    productIds: number[];
    baskets: Basket[];
    clusters: number[][];
    /** Every within-cluster pair, as `low:high`. */
    plantedPairs: Array<[number, number]>;
    /** Pairs one visitor created alone. */
    controlPairs: Array<[number, number]>;
}

/** A small deterministic PRNG (mulberry32). */
export function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}

export function plantStructure(options: PlantOptions = {}): PlantedData {
    const random = seededRandom(options.seed ?? 7);
    const count = options.products ?? 400;
    const firstId = options.firstId ?? 1;
    const clusters = options.clusters ?? 20;
    const clusterSize = options.clusterSize ?? 4;
    const visitorsPerCluster = options.visitorsPerCluster ?? 6;
    const noiseVisits = options.noiseVisits ?? 2_000;
    const controlPairCount = options.controlPairs ?? 15;
    const controlRepeats = options.controlRepeats ?? 6;

    const productIds = Array.from({ length: count }, (_, index) => firstId + index);
    const shuffled = [...productIds];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    const pick = () => productIds[Math.floor(random() * productIds.length)]!;

    const baskets: Basket[] = [];
    let visitor = 0;
    const clusterLists: number[][] = [];
    const plantedPairs: Array<[number, number]> = [];
    let cursor = 0;
    for (let c = 0; c < clusters; c += 1) {
        const members = shuffled.slice(cursor, cursor + clusterSize);
        cursor += clusterSize;
        clusterLists.push(members);
        for (let a = 0; a < members.length; a += 1) {
            for (let b = a + 1; b < members.length; b += 1) {
                plantedPairs.push([Math.min(members[a]!, members[b]!), Math.max(members[a]!, members[b]!)]);
            }
        }
        for (let v = 0; v < visitorsPerCluster; v += 1) {
            visitor += 1;
            const items = [...members, ...(random() < 0.5 ? [pick()] : [])];
            baskets.push({ owner: `planted-${visitor}`, weight: 1, items: items.map((productId) => ({ productId, weight: 1 })) });
        }
    }

    const controlPairs: Array<[number, number]> = [];
    for (let p = 0; p < controlPairCount; p += 1) {
        const a = shuffled[cursor]!;
        const b = shuffled[cursor + 1]!;
        cursor += 2;
        controlPairs.push([Math.min(a, b), Math.max(a, b)]);
        visitor += 1;
        for (let r = 0; r < controlRepeats; r += 1) {
            baskets.push({
                owner: `control-${visitor}`,
                weight: 1,
                items: [
                    { productId: a, weight: 1 },
                    { productId: b, weight: 1 },
                ],
            });
        }
    }

    for (let n = 0; n < noiseVisits; n += 1) {
        visitor += 1;
        const size = 2 + Math.floor(random() * 3);
        const items = new Set<number>();
        while (items.size < size) items.add(pick());
        baskets.push({ owner: `noise-${visitor}`, weight: 1, items: [...items].map((productId) => ({ productId, weight: 1 })) });
    }

    return { productIds, baskets, clusters: clusterLists, plantedPairs, controlPairs };
}
