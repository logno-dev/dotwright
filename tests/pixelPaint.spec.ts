import { expect, test, type Page } from "@playwright/test";

async function setup(page: Page) {
  await page.addInitScript(() => {
    if (localStorage.getItem("dotwright.files.v1")) return;
    localStorage.setItem("dotwright.files.v1", JSON.stringify([{
      id: "paint-test", name: "Paint test", width: 16, height: 16,
      source: "rect 0 0 1 1 #112233", createdAt: Date.now(), updatedAt: Date.now(),
    }]));
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await page.getByRole("button", { name: "Pixel paint", exact: true }).click();
}
async function stroke(page: Page, from: [number, number], to = from) {
  const canvas = page.getByLabel("Pixel painting canvas", { exact: true });
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + from[0] * 8 + 4, box.y + from[1] * 8 + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + to[0] * 8 + 4, box.y + to[1] * 8 + 4, { steps: 4 });
  await page.mouse.up();
}
async function pixel(page: Page, x: number, y: number) {
  return page.getByLabel("Pixel painting canvas", { exact: true }).evaluate((canvas: HTMLCanvasElement, point) =>
    Array.from(canvas.getContext("2d")!.getImageData(point[0], point[1], 1, 1).data), [x, y]);
}

test("paint shortcuts respect inputs and onion skins never enter the active pixels", async ({ page }) => {
  await setup(page);
  await stroke(page, [4, 2]);
  await page.keyboard.press("e");
  await expect(page.getByLabel("Eraser", { exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Paint color or runtime variable").press("b");
  await expect(page.getByLabel("Eraser", { exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Add frame").click();
  await page.getByRole("button", { name: "Onion skin", exact: true }).click();
  await expect(page.locator(".dw-onion")).toBeVisible();
  expect(await pixel(page, 4, 2)).toEqual([0, 0, 0, 0]);
  await page.getByLabel("Pixel painting canvas", { exact: true }).focus();
  await page.keyboard.press("b");
  await expect(page.getByLabel("Brush", { exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("]");
  await expect(page.getByLabel("Brush size")).toHaveValue("2");
});

test("opacity bakes each visible color once per stroke and skips empty space", async ({ page }) => {
  await setup(page);
  await stroke(page, [1, 0]);
  await page.getByLabel("Paint color or runtime variable").fill("#000000");
  await page.getByLabel("Paint opacity").fill("50");
  await stroke(page, [0, 0], [2, 0]);
  expect(await pixel(page, 0, 0)).toEqual([9, 17, 26, 255]);
  expect(await pixel(page, 1, 0)).toEqual([63, 78, 108, 255]);
  expect(await pixel(page, 2, 0)).toEqual([0, 0, 0, 0]);
  await stroke(page, [1, 0]);
  expect(await pixel(page, 1, 0)).toEqual([32, 39, 54, 255]);
  await page.getByLabel("Undo paint stroke").click();
  expect(await pixel(page, 1, 0)).toEqual([63, 78, 108, 255]);
  await page.getByLabel("Add frame").click();
  await expect(page.getByLabel("Paint opacity")).toHaveValue("50");
});

test("pixel alpha writes into empty space, survives frame paste and stays independent of shading", async ({page}) => {
  await setup(page);
  await page.getByLabel("Paint with alpha").check();
  const alpha = page.getByLabel("Pixel alpha");
  await alpha.fill("25");
  await stroke(page, [3, 2]);
  await alpha.fill("75");
  await stroke(page, [4, 2]);
  expect((await pixel(page, 3, 2))[3]).toBe(64);
  expect((await pixel(page, 4, 2))[3]).toBe(191);
  await page.getByLabel("Eyedropper").click();
  await stroke(page, [3, 2]);
  await expect(alpha).toHaveValue("25");
  await page.getByRole("button", {name:"Select", exact:true}).click();
  await stroke(page, [3, 2], [4, 2]);
  await page.getByLabel("Copy selection").click();
  await page.getByLabel("Add frame").click();
  await page.getByLabel("Paste selection").click();
  expect((await pixel(page, 3, 2))[3]).toBe(64);
  expect((await pixel(page, 4, 2))[3]).toBe(191);
  await page.getByLabel("Paint with alpha").uncheck();
  await expect(page.getByLabel("Paint opacity")).toHaveValue("100");
});

test("copy between frames keeps transparent gaps, remaps colors and moves without lifting the destination", async ({page}) => {
  await setup(page);
  await stroke(page, [2, 2]);
  const color = page.getByLabel("Paint color or runtime variable");
  await color.fill("#00ff00");
  await stroke(page, [4, 2]);
  await page.getByLabel("Add frame").click();
  await color.fill("#ff0000");
  await stroke(page, [2, 2], [4, 2]);
  const frame = (name: string) => page.getByRole("button", { name, exact: true });
  await frame("Frame 1").click();
  await frame("Select").click();
  await stroke(page, [2, 2], [4, 2]);
  await page.keyboard.press("Control+c");
  await frame("Frame 2").click();
  await page.keyboard.press("Meta+v");
  expect(await pixel(page, 2, 2)).toEqual([126, 156, 216, 255]);
  expect(await pixel(page, 3, 2)).toEqual([255, 0, 0, 255]);
  expect(await pixel(page, 4, 2)).toEqual([0, 255, 0, 255]);
  await stroke(page, [2, 2], [6, 6]);
  expect(await pixel(page, 2, 2)).toEqual([255, 0, 0, 255]);
  expect(await pixel(page, 6, 6)).toEqual([126, 156, 216, 255]);
  expect(await pixel(page, 7, 6)).toEqual([0, 0, 0, 0]);
  await page.keyboard.press("Control+z");
  expect(await pixel(page, 6, 6)).toEqual([0, 0, 0, 0]);
  await page.keyboard.press("Control+z");
  expect(await pixel(page, 4, 2)).toEqual([255, 0, 0, 255]);
  await frame("Frame 1").click();
  expect(await pixel(page, 3, 2)).toEqual([0, 0, 0, 0]);
  await frame("Select").click();
  await stroke(page, [4, 2]);
  await frame("Copy selection").click();
  await frame("Frame 2").click();
  await stroke(page, [9, 9]);
  await frame("Paste selection").click();
  expect(await pixel(page, 9, 9)).toEqual([0, 255, 0, 255]);
});

test("a legacy file gains independent, timed frames and survives reopening", async ({page}) => {
  await setup(page);
  await stroke(page, [2, 2]);
  await page.getByLabel("Duplicate frame").click();
  await page.getByLabel("Frame name").fill("Walk");
  await page.getByLabel("Frame duration in milliseconds").fill("240");
  await stroke(page, [3, 3]);
  await page.getByLabel("Move frame earlier").click();
  await page.getByLabel("Play animation").click();
  await page.getByLabel("Pause animation").click();
  await page.getByText("Save locally", {exact:true}).click();
  await page.reload();
  await page.getByRole("button", {name:"Edit",exact:true}).click();
  await expect(page.getByLabel("Frame name")).toHaveValue("Walk");
  await expect(page.getByLabel("Frame duration in milliseconds")).toHaveValue("240");
  expect(await pixel(page, 3, 3)).toEqual([126,156,216,255]);
  await page.getByRole("button", {name:"Frame 1",exact:true}).click();
  expect(await pixel(page, 3, 3)).toEqual([0,0,0,0]);
  expect(await pixel(page, 2, 2)).toEqual([126,156,216,255]);
});

test("paint settings follow the timeline while pixels stay on their frame", async ({page}) => {
  await setup(page);
  await stroke(page, [1, 1]);
  const color = page.getByLabel("Paint color or runtime variable");
  const size = page.getByLabel("Brush size");
  await color.fill("#fc12b5");
  await size.fill("5");
  await page.getByLabel("Round").check();
  await page.getByLabel("Filled shapes").check();
  await page.getByLabel("Grid", { exact: true }).uncheck();
  const zoom = page.getByRole("toolbar", { name: "Pixel painting tools" }).getByRole("combobox");
  await zoom.selectOption("12");
  await page.getByLabel("Ellipse", { exact: true }).click();
  await page.getByLabel("Add frame").click();
  await expect(color).toHaveValue("#fc12b5");
  await expect(size).toHaveValue("5");
  await expect(page.getByLabel("Round")).toBeChecked();
  await expect(page.getByLabel("Filled shapes")).toBeChecked();
  await expect(page.getByLabel("Grid", { exact: true })).not.toBeChecked();
  await expect(zoom).toHaveValue("12");
  await expect(page.getByLabel("Ellipse", { exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Brush", { exact: true }).click();
  await page.getByLabel("Pixel painting canvas").click({ position: { x: 102, y: 102 } });
  expect(await pixel(page, 6, 8)).toEqual([252, 18, 181, 255]);
  await page.getByRole("button", { name: "Frame 1", exact: true }).click();
  expect(await pixel(page, 6, 8)).toEqual([0, 0, 0, 0]);
  await page.getByRole("button", { name: "Script & shapes" }).click();
  await page.getByRole("button", { name: "Pixel paint", exact: true }).click();
  await expect(color).toHaveValue("#fc12b5");
  await expect(size).toHaveValue("5");
});

test("painting is continuous, undoable per stroke, and retains scripted artwork", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await setup(page);
  await stroke(page, [2, 2], [8, 2]);
  expect(await pixel(page, 5, 2)).toEqual([126, 156, 216, 255]);
  expect(await pixel(page, 0, 0)).toEqual([17, 34, 51, 255]);
  await page.getByLabel("Undo paint stroke").click();
  expect(await pixel(page, 5, 2)).toEqual([0, 0, 0, 0]);
  await page.getByLabel("Redo paint stroke").click();
  expect(await pixel(page, 5, 2)).toEqual([126, 156, 216, 255]);
  await page.getByRole("button", { name: "Eraser", exact: true }).click();
  await stroke(page, [5, 2]);
  expect(await pixel(page, 5, 2)).toEqual([0, 0, 0, 0]);
  await page.getByRole("button", { name: "Script & shapes", exact: true }).click();
  await expect(page.locator(".cm-content")).toContainText("pixels 0 0 16 16");
  await expect(page.locator(".cm-content")).toContainText("rect 0 0 1 1 #112233");
  expect(errors).toEqual([]);
});

test("fill, shapes, palette sampling, selection move and cancellation work", async ({ page }) => {
  await setup(page);
  await page.getByLabel("Paint color or runtime variable").fill("#ff0000");
  await page.getByRole("button", { name: "Rectangle", exact: true }).click();
  await page.getByText("Filled shapes", { exact: true }).click();
  await stroke(page, [2, 2], [4, 4]);
  expect(await pixel(page, 3, 3)).toEqual([255, 0, 0, 255]);
  await page.getByLabel("Paint color or runtime variable").fill("#00ff00");
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await stroke(page, [3, 3]);
  expect(await pixel(page, 2, 2)).toEqual([0, 255, 0, 255]);
  expect(await pixel(page, 5, 5)).toEqual([0, 0, 0, 0]);
  await page.getByRole("button", { name: "Eyedropper", exact: true }).click();
  await stroke(page, [3, 3]);
  await expect(page.getByLabel("Paint color or runtime variable")).toHaveValue("#00ff00");
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await stroke(page, [2, 2], [4, 4]);
  const marquee = page.locator(".pixel-paint-selection");
  await expect(marquee).toHaveCSS("width", "24px");
  await expect(marquee).toHaveCSS("left", "16px");
  await page.getByRole("button", { name: "Move selection", exact: true }).click();
  await stroke(page, [3, 3], [8, 8]);
  await expect(marquee).toHaveCSS("left", "56px");
  await page.getByRole("button", { name: "Deselect" }).click();
  await expect(marquee).toHaveCount(0);
  expect(await pixel(page, 8, 8)).toEqual([0, 255, 0, 255]);
  expect(await pixel(page, 3, 3)).toEqual([0, 0, 0, 0]);
  await page.getByRole("button", { name: "Brush", exact: true }).click();
  const box = (await page.getByLabel("Pixel painting canvas", { exact: true }).boundingBox())!;
  await page.mouse.move(box.x + 84, box.y + 84);
  await page.mouse.down();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await pixel(page, 10, 10)).toEqual([0, 0, 0, 0]);
});

test("painted layers persist, reopen in paint mode, and export as PNG", async ({ page }) => {
  await setup(page);
  await stroke(page, [6, 6]);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export PNG", exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
  await page.getByRole("button", { name: "Save locally", exact: true }).click();
  await page.getByRole("button", { name: "Back to local files", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pixel paint", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await pixel(page, 6, 6)).toEqual([126, 156, 216, 255]);
});
