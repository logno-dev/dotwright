import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePixelGrid, encodePixelGrid, parsePixelArt, shiftPixelArtSource, renderPixelArtToCanvas, renderPixelArtToPixi } from "../dist/index.js";

test("palette-indexed grids round-trip with transparency and runtime colors", () => {
  const grid = { x: -1, y: 2, width: 3, height: 2, palette: ["#ff0000", "$primary"],
    cells: [0, 0, 1, 2, 2, 2] };
  assert.deepEqual(decodePixelGrid(encodePixelGrid(grid)), grid);
  assert.match(encodePixelGrid(grid), /0:2,1:1,2:3$/);
});

test("malformed and oversized grids are rejected before rendering", () => {
  for (const line of [
    "pixels 0 0 513 1 #ff0000 1:513",
    "pixels 0 0 2 2 #ff0000 1:3",
    "pixels 0 0 1 1 #ff0000 1:999999999",
    "pixels 0 0 1 1 #ff0000 2:1",
    "pixels 0 0 1 1 #ff0000 1:0",
    "pixels 0.5 0 1 1 #ff0000 1:1",
    "pixels 0 0 1 1 invalid! 1:1",
    "pixels 0 0 1 1 #00ff00@101 1:1",
    "pixels 0 0 1 1 $primary@-10 1:1",
    "pixels 0 0 1 1 - 0:1 extra",
  ]) {
    assert.throws(() => decodePixelGrid(line), undefined, line);
    assert.ok(parsePixelArt(`canvas 4 4\n${line}`).errors.length, line);
  }
});

test("pixel layers remain a single native command with transparent cells", () => {
  const parsed = parsePixelArt("canvas 4 2\npixels 0 0 4 2 #ff0000 0:1,1:3,1:2,0:2");
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.commands.length, 1);
  assert.equal(parsed.commands[0].type, "pixels");
  assert.deepEqual(parsed.commands[0].cells, [0, 1, 1, 1, 1, 1, 0, 0]);
});

test("script shapes and pixels share palette aliases and runtime recoloring", () => {
  const source = "canvas 2 2\ncolor metal $primary\nrect 0 0 2 2 #112233\npixels 0 0 2 2 metal,$accent 1:2,2:2";
  const parsed = parsePixelArt(source, { primary: "#aabbcc", accent: "#ffcc00" });
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.commands[0].color, 0x112233);
  assert.deepEqual(parsed.commands[1].palette, [0xaabbcc, 0xffcc00]);
  assert.ok(parsePixelArt("canvas 1 1\npixels 0 0 1 1 nonexistent 1:1").errors.length);
});

test("dense grids do not consume the script's 1000-command allowance", () => {
  const grid = { x: 0, y: 0, width: 64, height: 64, palette: ["#ffffff", "#000000"],
    cells: Array.from({ length: 4096 }, (_, i) => i % 2 + 1) };
  const parsed = parsePixelArt(`canvas 64 64\n${encodePixelGrid(grid)}`);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.commands.length, 1);
  assert.ok(parsePixelArt(`canvas 1 1\n${"rect 0 0 1 1 #ffffff\n".repeat(1001)}`).errors.length);
});

test("total pixel allocation and layer count are bounded", () => {
  const parsed = parsePixelArt(`canvas 512 512\n${"pixels 0 0 512 512 - 0:262144\n".repeat(5)}`);
  assert.match(parsed.errors.join(), /cell.*limit/);
  assert.ok(parsePixelArt(`canvas 1 1\n${"pixels 0 0 1 1 - 0:1\n".repeat(1001)}`).errors.length);
});

test("moving artwork shifts grid origins without changing the bitmap", () => {
  assert.equal(shiftPixelArtSource("pixels 0 2 1 1 #ffffff 1:1", 3, -1),
    "pixels 3 1 1 1 #ffffff 1:1");
});

test("Canvas and Pixi both render compiled pixel spans with independent alpha", () => {
  const source = "canvas 2 1\nrect 0 0 2 1 #000000\npixels 0 0 2 1 #ffffff@25,$glow 1:1,2:1";
  const rects = [];
  const context = {
    canvas: { width: 2, height: 1, ownerDocument: {
      createElement() { return { getContext() { return { drawImage() {} }; } }; },
    } }, clearRect() {}, save() {}, restore() {},
    fillRect(...args) { rects.push([...args, this.globalAlpha]); },
  };
  const canvasResult = renderPixelArtToCanvas(context, source);
  assert.deepEqual(canvasResult.errors, []);
  assert.deepEqual(rects, [[0, 0, 2, 1, 1], [0, 0, 1, 1, .25], [1, 0, 1, 1, 1]]);
  const graphics = { rect(...args) { rects.push(args); return this; }, fill(style) { rects.at(-1).push(style.alpha ?? 1); return this; } };
  renderPixelArtToPixi(graphics, source);
  assert.deepEqual(rects.slice(3), rects.slice(0, 3));
});
