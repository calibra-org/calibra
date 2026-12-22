import assert from "node:assert/strict";
import { test } from "node:test";

import { releaseSpeed, turnDistance, turnFor } from "./carousel-drag";

test("a short deliberate drag turns the page, however wide the banner", () => {
    assert.equal(turnDistance(390), 58.5);
    assert.equal(turnDistance(1905), 120);
    assert.equal(turnFor(-130, 0, 1905), 1);
    assert.equal(turnFor(130, 0, 1905), -1);
    assert.equal(turnFor(-100, 0, 1905), 0);
});

test("a quick short swipe turns the page; a twitch or a slow nudge does not", () => {
    assert.equal(turnFor(-60, -8, 1905), 1);
    assert.equal(turnFor(60, 8, 390), -1);
    assert.equal(turnFor(-10, -8, 1905), 0);
    assert.equal(turnFor(-50, -2, 1905), 0);
});

test("a hand already moving back keeps the slide", () => {
    assert.equal(turnFor(-300, 8, 1905), 0);
    assert.equal(turnFor(-300, -8, 1905), 1);
});

test("the release speed is the last moments', and nothing after a pause", () => {
    const samples = [0, 10, 20, 30, 40].map((t) => ({ t, at: -t * 1.5 }));
    assert.equal(Math.round(releaseSpeed(samples, 45)), -25);
    assert.equal(releaseSpeed(samples, 300), 0);
    assert.equal(releaseSpeed([], 0), 0);
});
