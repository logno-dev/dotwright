import { createMemo, createSignal, Show } from "solid-js";
import { Download, Save, X } from "lucide-solid";
import { createPaintSettings, FrameEditor, type ArtworkFrame } from "dotwright-editor";
import "dotwright-editor/styles.css";
import {
  parsePixelArt,
  pixelArtSourceWithCanvas,
  renderPixelArtToCanvas,
  stripPixelArtCanvasCommand,
} from "dotwright-pixelscript";
import type { DotwrightFile } from "../types";

type PixelArtEditorProps = {
  file: DotwrightFile;
  onClose: () => void;
  onSave: (file: DotwrightFile) => void;
};

export default function PixelArtEditor(props: PixelArtEditorProps) {
  const [name, setName] = createSignal(props.file.name);
  const [width, setWidth] = createSignal(props.file.width);
  const [height, setHeight] = createSignal(props.file.height);
  const [frames, setFrames] = createSignal<ArtworkFrame[]>(props.file.frames?.length ? props.file.frames : [{
    id: crypto.randomUUID(), name: "Frame 1", duration: 150, source: stripPixelArtCanvasCommand(props.file.source),
  }]);
  const [index, setIndex] = createSignal(0);
  const [alphaMode, setAlphaMode] = createSignal(false);
  const paintSettings = createPaintSettings({ alphaMode });
  const source = () => frames()[index()].source;
  const [message, setMessage] = createSignal<string | null>(null);
  const dimensions = createMemo(() => ({
    width: Math.max(1, Math.min(2048, Math.round(width()))),
    height: Math.max(1, Math.min(2048, Math.round(height()))),
  }));
  const composedSource = createMemo(() =>
    pixelArtSourceWithCanvas(source(), dimensions().width, dimensions().height)
  );
  const parsed = createMemo(() => parsePixelArt(composedSource()));

  const save = () => {
    if (!name().trim()) {
      setMessage("Give this file a name before saving.");
      return;
    }
    const invalid = frames().find(frame => parsePixelArt(pixelArtSourceWithCanvas(frame.source, dimensions().width, dimensions().height)).errors.length);
    if (invalid) {
      setMessage(`Fix PixelScript errors in ${invalid.name} before saving.`);
      return;
    }
    props.onSave({
      id: props.file.id,
      name: name().trim(),
      width: dimensions().width,
      height: dimensions().height,
      source: frames()[0].source,
      frames: frames(),
      createdAt: props.file.createdAt,
      updatedAt: Date.now(),
    });
    setMessage("Saved locally.");
  };

  const exportPng = () => {
    if (parsed().errors.length > 0) {
      setMessage("Fix PixelScript errors before exporting.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = dimensions().width;
    canvas.height = dimensions().height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.imageSmoothingEnabled = false;
    renderPixelArtToCanvas(context, composedSource());
    const link = document.createElement("a");
    const safeName = name().trim().replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "") || "dotwright-art";
    link.download = `${safeName}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  return (
    <main class="dotwright-editor-shell">
      <header class="dotwright-document-header">
        <div>
          <span class="eyebrow">Dotwright canvas</span>
          <h1>{name()}</h1>
        </div>
        <button class="icon-action" aria-label="Back to local files" onClick={props.onClose}>
          <X size={19} />
        </button>
      </header>

      <div class="dotwright-document-metadata">
        <label>
          <span>Name</span>
          <input value={name()} onInput={(event) => setName(event.currentTarget.value)} />
        </label>
        <label>
          <span>Width</span>
          <input
            type="number"
            min="1"
            max="2048"
            step="1"
            value={width()}
            onInput={(event) => setWidth(Math.max(1, Math.round(Number(event.currentTarget.value) || 1)))}
          />
        </label>
        <label>
          <span>Height</span>
          <input
            type="number"
            min="1"
            max="2048"
            step="1"
            value={height()}
            onInput={(event) => setHeight(Math.max(1, Math.round(Number(event.currentTarget.value) || 1)))}
          />
        </label>
        <span>
          <label><input type="checkbox" checked={alphaMode()} onChange={e => setAlphaMode(e.currentTarget.checked)} />Paint with alpha</label>
          Saved locally in this browser
        </span>
      </div>

      <FrameEditor
        paintSettings={paintSettings}
        frames={frames()}
        index={index()}
        onSelect={setIndex}
        onChange={next => { setFrames(next); setMessage(null); }}
        width={dimensions().width}
        height={dimensions().height}
      />

      <Show when={message()}>
        <div class="dotwright-save-message">{message()}</div>
      </Show>
      <footer class="dotwright-document-actions">
        <button onClick={props.onClose}>Back to files</button>
        <button onClick={exportPng} disabled={parsed().errors.length > 0}>
          <Download size={14} /> Export PNG
        </button>
        <button class="primary" onClick={save} disabled={parsed().errors.length > 0}>
          <Save size={14} /> Save locally
        </button>
      </footer>
    </main>
  );
}
