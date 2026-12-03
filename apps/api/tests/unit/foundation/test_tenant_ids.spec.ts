import app from "@adonisjs/core/services/app";
import { test } from "@japa/runner";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";

/**
 * Static guard: every extra tenant a spec seeds (`const OTHER_TENANT_ID = 100_093` and friends) must
 * use an id no other spec or helper uses. CI splits the suite into shards that share one database
 * and one process, and the seed helpers upsert or `ON CONFLICT DO NOTHING` by id, so two files on the
 * same id with different slugs pass alone and fail together, depending only on how the shards fall.
 * (`search.spec` and the Composer helpers both used 100_093; the Composer request then 404ed.)
 */
const TENANT_ID_RE = /\bconst\s+(\w*TENANT\w*_ID)\s*=\s*([\d_]+)\s*;/g;

async function walkTsFiles(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const name of await readdir(dir)) {
        const full = join(dir, name);
        if ((await stat(full)).isDirectory()) out.push(...(await walkTsFiles(full)));
        else if (name.endsWith(".ts")) out.push(full);
    }
    return out;
}

test.group("Test tenant ids", () => {
    test("every seeded tenant id is declared in exactly one file", async ({ assert }) => {
        const root = app.makePath("tests");
        const owners = new Map<number, string[]>();
        for (const file of await walkTsFiles(root)) {
            const source = await readFile(file, "utf8");
            for (const match of source.matchAll(TENANT_ID_RE)) {
                const id = Number(match[2]!.replaceAll("_", ""));
                const where = `${relative(root, file)} (${match[1]})`;
                owners.set(id, [...(owners.get(id) ?? []), where]);
            }
        }
        const shared = [...owners].filter(([, files]) => files.length > 1).map(([id, files]) => `${id}: ${files.join(", ")}`);
        assert.deepEqual(shared, []);
        assert.isAbove(owners.size, 5);
    });
});
