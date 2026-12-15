import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, app, styles] = await Promise.all([
  readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/app.js", import.meta.url), "utf8"),
  readFile(new URL("../public/styles.css", import.meta.url), "utf8")
]);

test("reservation dropdown and shared schedule label each spot by level", () => {
  for (const [spot, level] of [[18, "P2"], [19, "P2"], [20, "P2"], [42, "P2"], [44, "P3"]]) {
    assert.match(html, new RegExp(`<option value="${spot}">${level} · Space ${spot}`));
    assert.match(html, new RegExp(`<span class="table-level">${level}</span><span>Space ${spot}</span>`));
    assert.match(app, new RegExp(`${spot}: "${level} · Space ${spot}"`));
  }
  assert.match(html, /P3 is Parking Level 3, one level below P2/);
});

test("all five spaces are interactive stalls with consistent availability states", () => {
  for (const spot of [18, 19, 20, 42, 44]) {
    assert.match(html, new RegExp(`class="parking-spot[^\"]*" data-map-spot="${spot}"`));
  }
  assert.match(app, /querySelector\("\.parking-map-card"\)\.addEventListener\("click", clickMapSpot\)/);
  assert.match(app, /button\.classList\.toggle\("is-available", matching.length === 0\)/);
  assert.match(app, /button\.classList\.toggle\("is-reserved", matching.length > 0 && !partial\)/);
  assert.match(styles, /\.additional-stall \{ position: relative; inset: auto;/);
  assert.match(styles, /\.parking-spot\.is-available/);
  assert.match(styles, /\.parking-spot\.is-reserved/);
});

test("additional stall drawings clearly disclaim physical placement", () => {
  assert.match(html, /illustrated stalls for spaces 42 and 44 are not to scale and do not show their physical position/i);
  assert.match(html, /One level below P2/);
});
