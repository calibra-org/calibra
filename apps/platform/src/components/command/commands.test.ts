import { describe, expect, it, vi } from "vitest";

import { type CommandTools, type ConsoleMemory, rootCommands, SHOP_ACTION_LIMIT, SHOP_LIMIT } from "./commands";

const EMPTY: ConsoleMemory = { recent: [], uses: {} };
const noBoost = () => 0;

function makeTools() {
    return {
        labels: { command: (key: string) => key, lifecycle: (key: string) => key },
        navigate: vi.fn<CommandTools["navigate"]>(),
        requestAction: vi.fn<CommandTools["requestAction"]>(),
        openShortcuts: vi.fn<CommandTools["openShortcuts"]>(),
    } satisfies CommandTools;
}

const shop = (id: number, status = "active", name = `Shop ${id}`) => ({ id, name, slug: `shop-${id}`, status });

describe("rootCommands", () => {
    it("lists recents, then every action, then the first shops for an empty query", () => {
        const tools = makeTools();
        const memory: ConsoleMemory = {
            recent: [
                { kind: "shop", id: "shop:3", title: "Aurora", subtitle: "aurora" },
                { kind: "action", id: "action:billing", title: "goBilling" },
                { kind: "action", id: "action:gone", title: "Removed" },
            ],
            uses: {},
        };
        const rows = rootCommands({
            tools,
            query: "",
            shops: Array.from({ length: 10 }, (_, i) => shop(i + 1)),
            memory,
            boost: noBoost,
        });
        const recent = rows.filter((r) => r.group === "recent");
        expect(recent.map((r) => r.id)).toEqual(["recent:shop:3", "recent:action:billing"]);
        expect(rows.filter((r) => r.group === "shops")).toHaveLength(SHOP_LIMIT);
        expect(rows.some((r) => r.group === "shopActions")).toBe(false);
        expect(rows.findIndex((r) => r.group === "actions")).toBeGreaterThan(rows.findIndex((r) => r.group === "recent"));

        recent[0]?.perform();
        expect(tools.navigate).toHaveBeenCalledWith("/tenants/3");
    });

    it("fuzzy-ranks actions by their English alt names and marks the title", () => {
        const rows = rootCommands({ tools: makeTools(), query: "overdue", shops: [], memory: EMPTY, boost: noBoost });
        expect(rows[0]?.id).toBe("action:overdue");
        expect(rows.find((r) => r.id === "action:plans")).toBeUndefined();
    });

    it("lets frecency reorder matches without reviving misses", () => {
        const query = "go";
        const plain = rootCommands({ tools: makeTools(), query, shops: [], memory: EMPTY, boost: noBoost });
        const boosted = rootCommands({
            tools: makeTools(),
            query,
            shops: [],
            memory: EMPTY,
            boost: (id) => (id === "action:plans" ? 0.9 : 0),
        });
        expect(plain[0]?.id).not.toBe("action:plans");
        expect(boosted[0]?.id).toBe("action:plans");
        expect(boosted.map((r) => r.id).toSorted()).toEqual(plain.map((r) => r.id).toSorted());
    });

    it("offers per-shop actions for the first matched shops only, gated on status", () => {
        const tools = makeTools();
        const shops = [shop(1, "active"), shop(2, "suspended"), shop(3, "archived"), shop(4), shop(5), shop(6)];
        const rows = rootCommands({ tools, query: "shop", shops, memory: EMPTY, boost: noBoost });
        const actions = rows.filter((r) => r.group === "shopActions");
        const shopIds = new Set(actions.map((r) => r.id.split(":")[1]));
        expect(shopIds.size).toBe(SHOP_ACTION_LIMIT);
        expect(actions.some((r) => r.id === "maintenance:1")).toBe(true);
        expect(actions.some((r) => r.id === "maintenance:2")).toBe(false);

        actions.find((r) => r.id === "status:2")?.perform();
        expect(tools.requestAction).toHaveBeenCalledWith({ action: "restore", shop: shops[1] });
        actions.find((r) => r.id === "status:3")?.perform();
        expect(tools.requestAction).toHaveBeenLastCalledWith({ action: "unarchive", shop: shops[2] });
        actions.find((r) => r.id === "pay:1")?.perform();
        expect(tools.navigate).toHaveBeenCalledWith("/tenants/1?tab=billing&do=pay");
    });

    it("keeps server order for shops but lifts frequently opened ones, marking matched letters", () => {
        const shops = [shop(1, "active", "Aurora"), shop(2, "active", "Aurum")];
        const rows = rootCommands({
            tools: makeTools(),
            query: "aur",
            shops,
            memory: EMPTY,
            boost: (id) => (id === "shop:2" ? 0.5 : 0),
        });
        const shopRows = rows.filter((r) => r.group === "shops");
        expect(shopRows.map((r) => r.id)).toEqual(["shop:2", "shop:1"]);
        expect(shopRows[1]?.marks).toEqual([0, 1, 2]);
    });
});
