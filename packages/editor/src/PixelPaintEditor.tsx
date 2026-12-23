import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { Brush, Eraser, PaintBucket, Pipette, Minus, Square, Circle, Scan, Move, Hand, Undo2, Redo2, Copy, ClipboardPaste } from "lucide-solid";
import {
  decodePixelGrid, encodePixelGrid, parsePixelArt, pixelArtSourceWithCanvas, pixelInk,
  renderPixelArtToCanvas, type PixelGrid, type PixelArtVariables,
} from "dotwright-pixelscript";

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };
type Tool = "brush" | "eraser" | "fill" | "picker" | "line" | "rect" | "ellipse" | "select" | "move" | "pan";

/** Share one instance across related canvases. Pixel data and gestures stay local. */
export function createPaintSettings(options: {
  /** Transform the display copy only. Edits and saves use the original source. */
  previewSource?: (source: string) => string;
  /** Store opacity in each painted pixel instead of shading the visible RGB. */
  alphaMode?: () => boolean;
  /** Called on an explicit switch into paint mode, not on frame changes. */
  onPaintMode?: () => void;
} = {}) {
  return {
    ...options,
    tool: createSignal<Tool>("brush"),
    color: createSignal("#7e9cd8"),
    opacity: createSignal(100),
    pixelAlpha: createSignal(100),
    size: createSignal(1),
    round: createSignal(false),
    filled: createSignal(false),
    zoom: createSignal(8),
    fit: createSignal(false),
    dock: createSignal<HTMLElement>(),
    onion: createSignal(false),
    onionOpacity: createSignal(30),
    neighbors: undefined as (() => { source: string; variables?: PixelArtVariables }[]) | undefined,
    gridVisible: createSignal(true),
    clipboard: createSignal<PixelGrid | null>(null),
    paste: undefined as (() => void) | undefined,
  };
}
export type PaintSettings = ReturnType<typeof createPaintSettings>;

const tools = [
  { id: "brush", key: "B", label: "Brush", icon: Brush }, { id: "eraser", key: "E", label: "Eraser", icon: Eraser },
  { id: "fill", key: "G", label: "Fill", icon: PaintBucket }, { id: "picker", key: "I", label: "Eyedropper", icon: Pipette },
  { id: "line", key: "L", label: "Line", icon: Minus }, { id: "rect", key: "R", label: "Rectangle", icon: Square },
  { id: "ellipse", key: "U", label: "Ellipse", icon: Circle }, { id: "select", key: "M", label: "Select", icon: Scan },
  { id: "move", key: "V", label: "Move selection", icon: Move }, { id: "pan", key: "H", label: "Pan", icon: Hand },
] as const;
const clone = (grid: PixelGrid): PixelGrid => ({ ...grid, palette: [...grid.palette], cells: [...grid.cells] });
const boxBetween = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1,
});

export default function PixelPaintEditor(props: {
  settings: PaintSettings;
  source: string; width: number; height: number; variables?: PixelArtVariables;
  onChange: (source: string) => void; onUndo: () => void; onRedo: () => void;
}) {
  const {
    tool: [tool, setTool], color: [color, setColor], size: [size, setSize],
    opacity: [opacity, setOpacity],
    pixelAlpha: [pixelAlpha, setPixelAlpha],
    round: [round, setRound], filled: [filled, setFilled], zoom: [zoom, setZoom],
    gridVisible: [gridVisible, setGridVisible],
    clipboard: [clipboard, setClipboard],
  } = props.settings;
  const [draft, setDraft] = createSignal<PixelGrid | null>(null);
  const [selection, setSelection] = createSignal<Box | null>(null);
  const [message, setMessage] = createSignal("");
  let canvas!: HTMLCanvasElement;
  let viewport!: HTMLDivElement;
  const [fit, setFit] = props.settings.fit;
  const [dock] = props.settings.dock;
  const scales = [1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64];
  function fitCanvas() {
    if (!fit() || !viewport.clientWidth) return;
    const limit = Math.min((viewport.clientWidth - 36) / props.width, (viewport.clientHeight - 36) / props.height);
    setZoom(scales.filter(n => n <= limit).pop() ?? 1);
  }
  onMount(() => {
    const observer = new ResizeObserver(fitCanvas);
    observer.observe(viewport);
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
          event.shiftKey || gesture || !viewport.getClientRects().length ||
          !(event.target instanceof HTMLElement) ||
          event.target.closest("input, textarea, select, [contenteditable], [role=dialog], dialog") ||
          document.querySelector("dialog[open], [aria-modal=true]:not([hidden])")) return;
      const scope = viewport.closest(".dw-workspace") ?? viewport.closest(".pixel-art-editor-page");
      if (!scope?.contains(event.target) && (event.target !== document.body ||
          document.querySelectorAll(".pixel-paint-editor").length !== 1)) return;
      const item = tools.find(t => t.key === event.key.toUpperCase());
      if (item) setTool(item.id);
      else if (event.key === "[" || event.key === "]") setSize(n => Math.max(1, Math.min(32, n + (event.key === "]" ? 1 : -1))));
      else return;
      event.preventDefault();
      canvas.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", shortcut);
    onCleanup(() => { observer.disconnect(); window.removeEventListener("keydown", shortcut); });
  });
  // While a paste is selected, drag only the copied pixels, not the art
  // visible through their gaps. Keep the original layer for repeated moves.
  let pasted: { under: PixelGrid; stamp: PixelGrid; source: string } | undefined;
  let gesture: {
    id: number; start: Point; last: Point; baseline: PixelGrid; source: string;
    line: number; tool: Tool; selection: Box | null; scroll: Point; client: Point;
    blend?: (x: number, y: number) => string | undefined;
  } | null = null;

  const layer = createMemo(() => {
    const lines = props.source.split(/\r?\n/);
    let line = -1;
    lines.forEach((value, index) => { if (/^\s*pixels\s/i.test(value)) line = index; });
    try {
      return { line, grid: line < 0 ? {
        x: 0, y: 0, width: props.width, height: props.height, palette: [],
        cells: Array(props.width * props.height).fill(0),
      } : decodePixelGrid(lines[line].split("//", 1)[0]), error: "" };
    } catch (error) {
      return { line, grid: null, error: String(error) };
    }
  });
  const current = () => draft() || layer().grid;
  const sourceWithGrid = (grid: PixelGrid, original = props.source, line = layer().line) => {
    const lines = original.split(/\r?\n/);
    if (line < 0) lines.push(encodePixelGrid(grid));
    else {
      const comment = lines[line].indexOf("//");
      lines[line] = encodePixelGrid(grid) + (comment >= 0 ? ` ${lines[line].slice(comment)}` : "");
    }
    return lines.join("\n");
  };
  const alphaMode = () => props.settings.alphaMode?.() ?? false;
  const brushToken = () => color().trim() + (alphaMode() && pixelAlpha() < 100 ? `@${pixelAlpha()}` : "");
  function sample(token: string) {
    const ink = pixelInk(token);
    setColor(ink.color);
    if (alphaMode()) setPixelAlpha(Math.round(ink.alpha * 100));
  }
  const paintIndex = (grid: PixelGrid, value = brushToken()) => {
    if (!/^(?:#[\da-f]{6}|\$?[A-Za-z_]\w*)(?:@(?:[1-9]\d?|100))?$/i.test(value)) throw new Error("Choose a hex color, named color or $variable.");
    let index = grid.palette.indexOf(value);
    if (index < 0) {
      if (grid.palette.length >= 256) throw new Error("The layer palette is full (256 colors).");
      index = grid.palette.push(value) - 1;
    }
    return index + 1;
  };
  function copySelection() {
    cancel();
    const grid = layer().grid, box = selection();
    if (!grid || !box) return;
    const cells = Array.from({ length: box.width * box.height }, (_, i) =>
      grid.cells[(box.y + Math.floor(i / box.width)) * grid.width + box.x + i % box.width]);
    if (!cells.some(Boolean)) return setMessage("Select painted pixels to copy.");
    setClipboard({ ...box, x: grid.x + box.x, y: grid.y + box.y, cells, palette: [...grid.palette] });
    setMessage(`Copied ${box.width} × ${box.height} pixels.`);
  }
  function overlay(grid: PixelGrid, stamp: PixelGrid, at: Point) {
    const indices = new Map<number, number>();
    stamp.cells.forEach((pixel, i) => {
      if (!pixel) return;
      if (!indices.has(pixel)) indices.set(pixel, paintIndex(grid, stamp.palette[pixel - 1]));
      grid.cells[(at.y + Math.floor(i / stamp.width)) * grid.width + at.x + i % stamp.width] = indices.get(pixel)!;
    });
  }
  function pasteSelection() {
    cancel();
    const under = layer().grid, stamp = clipboard();
    if (!under || !stamp) return;
    const { width, height } = stamp;
    if (width > under.width || height > under.height) return setMessage("Selection is larger than this layer.");
    const box = {
      x: Math.max(0, Math.min(under.width - width, selection()?.x ?? stamp.x - under.x)),
      y: Math.max(0, Math.min(under.height - height, selection()?.y ?? stamp.y - under.y)),
      width, height,
    };
    try {
      const grid = clone(under);
      overlay(grid, stamp, box);
      const source = sourceWithGrid(grid);
      pasted = { under, stamp, source };
      setSelection(box);
      setTool("move");
      setMessage("");
      if (source !== props.source) props.onChange(source);
      canvas.focus({ preventScroll: true });
    } catch (error) { setMessage(String(error)); }
  }
  props.settings.paste = pasteSelection;
  onCleanup(() => {
    if (props.settings.paste === pasteSelection) props.settings.paste = undefined;
  });
  // Freeze the rendered colors once, including scripted artwork and variables.
  // Overlapping brush stamps then have the same strength as a single dab.
  const startBlend = () => {
    const ink = swatchColor(color().trim());
    if (ink === "transparent") throw new Error("Choose a valid paint color.");
    const rgb = [1, 3, 5].map(i => parseInt(ink.slice(i, i + 2), 16));
    const strength = opacity() / 100;
    const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    return (x: number, y: number) => {
      const offset = (y * width + x) * 4;
      if (x < 0 || y < 0 || x >= width || y >= height || !data[offset + 3]) return;
      return "#" + rgb.map((channel, i) => {
        const base = data[offset + i];
        return Math.round(base + (channel - base) * strength).toString(16).padStart(2, "0");
      }).join("");
    };
  };
  const write = (grid: PixelGrid, x: number, y: number, index: number) => {
    const selected = selection();
    if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return;
    if (selected && (x < selected.x || y < selected.y ||
      x >= selected.x + selected.width || y >= selected.y + selected.height)) return;
    if (gesture?.blend) {
      const mixed = gesture.blend(x + grid.x, y + grid.y);
      if (!mixed) return;
      index = paintIndex(grid, mixed);
    }
    grid.cells[y * grid.width + x] = index;
    return true;
  };
  const stamp = (grid: PixelGrid, point: Point, index: number) => {
    const diameter = size();
    const offset = Math.floor((diameter - 1) / 2);
    for (let y = 0; y < diameter; y++) for (let x = 0; x < diameter; x++) {
      if (round() && Math.hypot(x - (diameter - 1) / 2, y - (diameter - 1) / 2) > diameter / 2) continue;
      write(grid, point.x + x - offset, point.y + y - offset, index);
    }
  };
  const line = (a: Point, b: Point, visit: (point: Point) => void) => {
    let { x, y } = a;
    const dx = Math.abs(b.x - x), dy = -Math.abs(b.y - y);
    const sx = x < b.x ? 1 : -1, sy = y < b.y ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      visit({ x, y });
      if (x === b.x && y === b.y) break;
      const twice = error * 2;
      if (twice >= dy) { error += dy; x += sx; }
      if (twice <= dx) { error += dx; y += sy; }
    }
  };
  const pointAt = (event: PointerEvent, grid: PixelGrid): Point => {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(grid.width - 1, Math.floor((event.clientX - bounds.left) / zoom()) - grid.x)),
      y: Math.max(0, Math.min(grid.height - 1, Math.floor((event.clientY - bounds.top) / zoom()) - grid.y)),
    };
  };
  const update = (event: PointerEvent) => {
    if (!gesture || gesture.id !== event.pointerId) return;
    if (gesture.tool === "fill") return;
    if (gesture.tool === "pan") {
      viewport.scrollLeft = gesture.scroll.x - event.clientX + gesture.client.x;
      viewport.scrollTop = gesture.scroll.y - event.clientY + gesture.client.y;
      return;
    }
    const point = pointAt(event, gesture.baseline);
    if (gesture.tool === "select" || (gesture.tool === "move" && !gesture.selection)) {
      setSelection(boxBetween(gesture.start, point));
      return;
    }
    const grid = clone(["brush", "eraser"].includes(gesture.tool) ? current()! : gesture.baseline);
    if (gesture.tool === "move") {
      const selected = gesture.selection;
      if (!selected) return;
      const dx = Math.max(-selected.x, Math.min(grid.width - selected.width - selected.x, point.x - gesture.start.x));
      const dy = Math.max(-selected.y, Math.min(grid.height - selected.height - selected.y, point.y - gesture.start.y));
      setSelection({ ...selected, x: selected.x + dx, y: selected.y + dy });
      if (pasted) {
        const next = clone(pasted.under);
        overlay(next, pasted.stamp, selection()!);
        setDraft(next);
        return;
      }
      for (let y = 0; y < selected.height; y++) for (let x = 0; x < selected.width; x++)
        grid.cells[(selected.y + y) * grid.width + selected.x + x] = 0;
      for (let y = 0; y < selected.height; y++) for (let x = 0; x < selected.width; x++) {
        const tx = selected.x + x + dx, ty = selected.y + y + dy;
        const pixel = gesture.baseline.cells[(selected.y + y) * grid.width + selected.x + x];
        if (pixel) grid.cells[ty * grid.width + tx] = pixel;
      }
    } else {
      const index = gesture.tool === "eraser" || gesture.blend ? 0 : paintIndex(grid);
      if (["brush", "eraser", "line"].includes(gesture.tool)) {
        line(gesture.tool === "line" ? gesture.start : gesture.last, point, (p) => stamp(grid, p, index));
      } else if (gesture.tool === "rect" || gesture.tool === "ellipse") {
        const box = boxBetween(gesture.start, point);
        const inside = (x: number, y: number) =>
          ((x - (box.width - 1) / 2) / (box.width / 2)) ** 2 +
          ((y - (box.height - 1) / 2) / (box.height / 2)) ** 2 <= 1;
        for (let y = 0; y < box.height; y++) for (let x = 0; x < box.width; x++) {
          const edge = gesture.tool === "rect"
            ? x === 0 || y === 0 || x === box.width - 1 || y === box.height - 1
            : inside(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1));
          if ((filled() && (gesture.tool === "rect" || inside(x, y))) || edge)
            write(grid, box.x + x, box.y + y, index);
        }
      }
    }
    gesture.last = point;
    setDraft(grid);
  };
  const cancel = () => {
    if (gesture) setSelection(gesture.selection);
    gesture = null;
    setDraft(null);
  };
  const down = (event: PointerEvent & { currentTarget: HTMLCanvasElement }) => {
    if (event.button !== 0 && event.button !== 1) return;
    const baseline = layer().grid;
    if (!baseline || gesture) return;
    setMessage("");
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    const point = pointAt(event, baseline);
    if (event.button !== 1 && tool() !== "move" && tool() !== "pan" && tool() !== "picker") pasted = undefined;
    if (tool() === "picker") {
      const index = baseline.cells[point.y * baseline.width + point.x];
      if (index) sample(baseline.palette[index - 1]);
      else setMessage("Transparent pixel. Use the eraser to paint transparency.");
      return;
    }
    gesture = { id: event.pointerId, start: point, last: point, baseline: clone(baseline),
      source: props.source, line: layer().line, tool: event.button === 1 ? "pan" : tool(),
      selection: selection(), scroll: { x: viewport.scrollLeft, y: viewport.scrollTop },
      client: { x: event.clientX, y: event.clientY } };
    event.currentTarget.setPointerCapture(event.pointerId);
    try {
      if (!alphaMode() && opacity() < 100 && ["brush", "line", "rect", "ellipse", "fill"].includes(gesture.tool)) {
        if (!opacity()) return cancel();
        gesture.blend = startBlend();
      }
      if (gesture.tool === "fill") {
        const grid = clone(baseline), index = gesture.blend ? 0 : paintIndex(grid);
        const original = grid.cells[point.y * grid.width + point.x];
        const queue = [point.y * grid.width + point.x], visited = new Set<number>();
        while (queue.length) {
          const position = queue.pop()!;
          if (visited.has(position) || grid.cells[position] !== original) continue;
          visited.add(position);
          const x = position % grid.width, y = Math.floor(position / grid.width);
          if (!write(grid, x, y, index)) continue;
          if (x > 0) queue.push(position - 1);
          if (x + 1 < grid.width) queue.push(position + 1);
          if (y > 0) queue.push(position - grid.width);
          if (y + 1 < grid.height) queue.push(position + grid.width);
        }
        setDraft(grid);
      } else update(event);
    } catch (error) { setMessage(String(error)); cancel(); }
  };
  const up = (event: PointerEvent & { currentTarget: HTMLCanvasElement }) => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const active = gesture;
    try {
      if (!["fill", "picker"].includes(active.tool)) update(event);
      const result = draft();
      if (result && props.source === active.source &&
          (!active.blend || result.cells.some((cell, i) => cell !== active.baseline.cells[i]))) {
        const next = sourceWithGrid(result, active.source, active.line);
        if (pasted && active.tool === "move") pasted.source = next;
        gesture = null;
        if (next !== props.source) props.onChange(next);
      }
      gesture = null;
    } catch (error) { setMessage(String(error)); }
    cancel();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  createEffect(() => {
    if (props.source !== pasted?.source) pasted = undefined;
    cancel();
  });
  createEffect(() => { props.width; props.height; cancel(); setSelection(null); });
  createEffect(() => {
    const grid = current();
    const source = grid && draft() ? sourceWithGrid(grid) : props.source;
    if (!canvas) return;
    canvas.width = props.width;
    canvas.height = props.height;
    const preview = props.settings.previewSource?.(source) ?? source;
    renderPixelArtToCanvas(canvas.getContext("2d")!, pixelArtSourceWithCanvas(preview, props.width, props.height), props.variables, { allowPartial: true });
  });
  const swatchColor = (token: string) => {
    const definitions = props.source.split(/\r?\n/).filter((line) => /^\s*color\s/.test(line)).join("\n");
    const parsed = parsePixelArt(`canvas 1 1\n${definitions}\nrect 0 0 1 1 ${pixelInk(token).color}`, props.variables);
    const command = parsed.commands[0];
    return command && "color" in command && typeof command.color === "number"
      ? `#${command.color.toString(16).padStart(6, "0")}` : "transparent";
  };
  function deselect() { cancel(); pasted = undefined; setSelection(null); }
  function cleanPalette() {
    const grid = layer().grid;
    if (!grid) return;
    const used = new Set(grid.cells);
    const palette = [...new Set(grid.palette.filter((_, i) => used.has(i + 1)))];
    const remap = [0, ...grid.palette.map(token => palette.indexOf(token) + 1)];
    const removed = grid.palette.length - palette.length;
    if (removed) {
      deselect();
      props.onChange(sourceWithGrid({ ...grid, palette, cells: grid.cells.map(i => remap[i]) }));
    }
    setMessage(`${removed} slots freed · ${palette.length}/256 colors`);
  }
  function Preview() {
    let preview!: HTMLCanvasElement;
    createEffect(() => {
      const raw = draft() ? sourceWithGrid(draft()!) : props.source;
      preview.width = props.width;
      preview.height = props.height;
      renderPixelArtToCanvas(preview.getContext("2d")!, pixelArtSourceWithCanvas(
        props.settings.previewSource?.(raw) ?? raw, props.width, props.height), props.variables, { allowPartial: true });
    });
    return <canvas class="dw-live-preview" ref={preview} aria-label="Artwork preview" />;
  }
  function Ghost(p: { source: string; variables?: PixelArtVariables }) {
    let ghost!: HTMLCanvasElement;
    createEffect(() => {
      ghost.width = props.width;
      ghost.height = props.height;
      renderPixelArtToCanvas(ghost.getContext("2d")!, pixelArtSourceWithCanvas(
        props.settings.previewSource?.(p.source) ?? p.source, props.width, props.height), p.variables, { allowPartial: true });
    });
    return <canvas class="dw-onion" ref={ghost} aria-hidden="true" style={{ opacity: props.settings.onionOpacity[0]() / 100 }} />;
  }
  const swatches = createMemo(() => [...new Set([...(layer().grid?.palette ?? []),
    ...Object.entries(props.variables ?? {}).filter(([, v]) => typeof v === "string" && /^#[\da-f]{6}$/i.test(v)).map(([k]) => `$${k}`)])]);
  function Palette() {
    return <div class="dw-inks">
      <div class="dw-ink-heading">Swatches · {layer().grid?.palette.length ?? 0}/256
        <button type="button" onClick={cleanPalette} title="Remove unused and duplicate colors">Clean palette</button>
      </div>
      <div class="pixel-paint-palette" aria-label="Layer palette">
        <For each={swatches()}>{token => <button type="button" title={token} aria-label={`Paint with ${token}`}
          classList={{ active: brushToken() === token }} style={{ "background-color": swatchColor(token), opacity: pixelInk(token).alpha }}
          onClick={() => sample(token)} />}</For>
      </div>
    </div>;
  }
  return <section class="pixel-paint-editor" onKeyDown={(event) => {
    if ((event.target as HTMLElement).matches("input,select")) return;
    const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase();
    if (shortcut === "c" && selection()) {
      event.preventDefault(); copySelection();
    } else if (shortcut === "v" && clipboard()) {
      event.preventDefault(); pasteSelection();
    } else if (shortcut === "z") {
      event.preventDefault(); cancel(); event.shiftKey ? props.onRedo() : props.onUndo();
    } else if (event.key === "Escape") deselect();
    else if (event.key === "Delete" || event.key === "Backspace") {
      const grid = layer().grid;
      if (grid && selection()) {
        event.preventDefault();
        const next = clone(grid), box = selection()!;
        for (let y = box.y; y < box.y + box.height; y++)
          for (let x = box.x; x < box.x + box.width; x++) next.cells[y * next.width + x] = 0;
        props.onChange(sourceWithGrid(next));
      }
    }
  }}>
    <div class="pixel-paint-controls" role="toolbar" aria-label="Pixel painting tools">
      <div class="dw-tools">
      <For each={tools}>{(item) => <button type="button" classList={{ active: tool() === item.id }}
        title={`${item.label} (${item.key})`} aria-label={item.label} aria-keyshortcuts={item.key} aria-pressed={tool() === item.id}
        onClick={() => { cancel(); setTool(item.id); }}><item.icon size={17} /><kbd>{item.key}</kbd></button>}</For>
      <hr />
      <button type="button" title="Undo" aria-label="Undo paint stroke" onClick={() => { cancel(); props.onUndo(); }}><Undo2 size={16} /></button>
      <button type="button" title="Redo" aria-label="Redo paint stroke" onClick={() => { cancel(); props.onRedo(); }}><Redo2 size={16} /></button>
      <button type="button" title="Copy selection (Ctrl/Cmd+C)" aria-label="Copy selection" disabled={!selection()} onClick={copySelection}><Copy size={16} /></button>
      <button type="button" title="Paste selection (Ctrl/Cmd+V)" aria-label="Paste selection" disabled={!clipboard()} onClick={pasteSelection}><ClipboardPaste size={16} /></button>
      </div>
      <div class="dw-options">
      <label>Color <input type="color" value={/^#[\da-f]{6}$/i.test(color()) ? color() : "#7e9cd8"} onInput={(event) => setColor(event.currentTarget.value)} /></label>
      <input aria-label="Paint color or runtime variable" value={color()} onInput={(event) => setColor(event.currentTarget.value)} />
      <Show when={alphaMode()} fallback={<label title="Blend once per stroke into opaque colors. Transparent gaps stay clear.">
        Opacity <input aria-label="Paint opacity" type="range" min="0" max="100" value={opacity()}
          onInput={(event) => setOpacity(event.currentTarget.valueAsNumber)} /> {opacity()}%
      </label>}>
        <label title="Set the opacity of each new pixel, including on empty space. Erase for fully transparent pixels.">
          Pixel alpha <input aria-label="Pixel alpha" type="range" min="1" max="100" value={pixelAlpha()}
            onInput={event => setPixelAlpha(event.currentTarget.valueAsNumber)} /> {pixelAlpha()}%
        </label>
      </Show>
      <label>Brush <input aria-label="Brush size" type="number" min="1" max="32" value={size()}
        onInput={(event) => setSize(Math.max(1, Math.min(32, Number(event.currentTarget.value) || 1)))} /></label>
      <label><input type="checkbox" checked={round()} onChange={(event) => setRound(event.currentTarget.checked)} />Round</label>
      <label><input type="checkbox" checked={filled()} onChange={(event) => setFilled(event.currentTarget.checked)} />Filled shapes</label>
      <label>Zoom <select value={zoom()} onChange={(event) => { setFit(false); setZoom(Number(event.currentTarget.value)); }}>
        <For each={scales}>{(value) => <option value={value}>{value * 100}%</option>}</For>
      </select></label>
      <button type="button" aria-pressed={fit()} onClick={() => { setFit(true); fitCanvas(); }}>Fit</button>
      <label><input type="checkbox" checked={gridVisible()} onChange={(event) => setGridVisible(event.currentTarget.checked)} />Grid</label>
      <button type="button" onClick={deselect}>Deselect</button>
      </div>
    </div>
    <Show when={dock()} fallback={<Palette />}>{mount =>
      <Portal mount={mount()}><Preview /><Palette />
        <p class="pixel-paint-help">[ ] resize the brush. M selects, Ctrl/Cmd+C copies, Ctrl/Cmd+V pastes. Escape deselects. Paint edits the last pixel layer.</p>
      </Portal>
    }</Show>
    <Show when={layer().error || message()}><p role="status">{layer().error || message()}</p></Show>
    <div class="pixel-paint-viewport" ref={viewport}>
      <div class="pixel-paint-surface" style={{
        width: `${props.width * zoom()}px`, height: `${props.height * zoom()}px`,
        "--paint-zoom": `${zoom()}px`,
      }}>
        <canvas ref={canvas} tabIndex={0} aria-label="Pixel painting canvas"
          style={{ width: "100%", height: "100%", cursor: tool() === "pan" ? "grab" : "crosshair" }}
          onPointerDown={down} onPointerMove={(event) => {
            try { update(event); } catch (error) { setMessage(String(error)); cancel(); }
          }} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel} />
        <Show when={props.settings.onion[0]()}>
          <For each={props.settings.neighbors?.()}>{frame => <Ghost source={frame.source} variables={frame.variables} />}</For>
        </Show>
        <Show when={gridVisible() && zoom() >= 4}><div class="pixel-paint-grid" /></Show>
        <Show when={selection()}>{box =>
          <div class="pixel-paint-selection" aria-hidden="true" style={{
            position: "absolute", "pointer-events": "none", "box-sizing": "border-box",
            border: "1px dashed white", outline: "1px solid black",
            left: `${(box().x + (layer().grid?.x ?? 0)) * zoom()}px`,
            top: `${(box().y + (layer().grid?.y ?? 0)) * zoom()}px`,
            width: `${box().width * zoom()}px`, height: `${box().height * zoom()}px`,
          }} />
        }</Show>
      </div>
    </div>
  </section>;
}
