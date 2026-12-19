/** Palette-indexed pixels. Zero is transparent; palette entries start at one. */
export type PixelGrid = {
  x: number;
  y: number;
  width: number;
  height: number;
  palette: string[];
  cells: number[];
};

/** Palette tokens carry opacity through selection, movement and palette remapping. */
export function pixelInk(token: string) {
  const [color, percent] = token.split("@");
  return { color, alpha: percent === undefined ? 1 : Number(percent) / 100 };
}

export function decodePixelGrid(line: string): PixelGrid {
  const [op, sx, sy, sw, sh, colors, data, ...extra] = line.trim().split(/\s+/);
  const [x, y, width, height] = [sx, sy, sw, sh].map(Number);
  if (op?.toLowerCase() !== "pixels" || extra.length || !data ||
      ![x, y, width, height].every(Number.isSafeInteger) ||
      width < 1 || height < 1 || width > 512 || height > 512) {
    throw new Error("pixels requires integer x y, width height (1–512), palette and runs");
  }
  const palette = colors === "-" ? [] : colors.split(",");
  if (palette.length > 256 || palette.some((color) => !/^(?:#[\da-f]{6}|\$?[A-Za-z_]\w*)(?:@(?:[1-9]\d?|100))?$/i.test(color))) {
    throw new Error("pixel palette requires up to 256 colors or $variables with optional @1–100 opacity");
  }
  const cells: number[] = [];
  for (const run of data.split(",")) {
    if (!/^\d+:\d+$/.test(run)) throw new Error("pixel runs must be index:count");
    const [index, count] = run.split(":").map(Number);
    if (!Number.isSafeInteger(count) || count < 1 || index > palette.length ||
        cells.length + count > width * height) throw new Error("invalid pixel run");
    for (let i = 0; i < count; i++) cells.push(index);
  }
  if (cells.length !== width * height) throw new Error("pixel runs must fill the grid exactly");
  return { x, y, width, height, palette, cells };
}

export function encodePixelGrid(grid: PixelGrid): string {
  const runs: string[] = [];
  for (let start = 0; start < grid.cells.length;) {
    let end = start + 1;
    while (end < grid.cells.length && grid.cells[end] === grid.cells[start]) end++;
    runs.push(`${grid.cells[start]}:${end - start}`);
    start = end;
  }
  const line = `pixels ${grid.x} ${grid.y} ${grid.width} ${grid.height} ${grid.palette.join(",") || "-"} ${runs.join(",")}`;
  decodePixelGrid(line);
  return line;
}
