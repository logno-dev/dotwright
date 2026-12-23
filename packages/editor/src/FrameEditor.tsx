import { createEffect, createSignal, For, Index, onCleanup, Show } from "solid-js";
import { ArrowLeft, ArrowRight, Copy, Pause, Play, Plus, Trash2 } from "lucide-solid";
import { encodePixelGrid, pixelArtSourceWithCanvas, renderPixelArtToCanvas, type PixelArtVariables } from "dotwright-pixelscript";
import PixelScriptEditor, { type PixelScriptEditorProps } from "./PixelScriptEditor";
import { createPaintSettings, type PaintSettings } from "./PixelPaintEditor";

export type ArtworkFrame = {
  id: string;
  name: string;
  source: string;
  duration: number;
  variables?: PixelArtVariables;
};

export type FrameEditorProps = {
  paintSettings?: PaintSettings;
  width: number;
  height: number;
  frames: ArtworkFrame[];
  index: number;
  onSelect: (index: number) => void;
  onChange: (frames: ArtworkFrame[]) => void;
  /** Named, fixed slots for hosts with their own animation conventions. */
  fixed?: boolean;
  sequence?: number[];
  variableSuggestions?: PixelScriptEditorProps["variableSuggestions"];
};

export default function FrameEditor(props: FrameEditorProps) {
  // Share the clipboard signals but keep timeline commands local to this editor.
  const paintSettings = { ...(props.paintSettings ?? createPaintSettings()) };
  const selected = () => props.frames[props.index];
  const [onion, setOnion] = paintSettings.onion;
  const [opacity, setOpacity] = paintSettings.onionOpacity;
  paintSettings.neighbors = () => [props.index - 1, props.index + 1]
    .filter(i => props.frames[i] && (!props.sequence?.includes(props.index) || props.sequence.includes(i)))
    .map(i => props.frames[i]);
  const [playing, setPlaying] = createSignal(false);
  const [step, setStep] = createSignal(0);
  const sequence = () => props.sequence ?? props.frames.map((_, i) => i);
  const preview = () => playing() ? props.frames[sequence()[step() % sequence().length]] ?? selected() : selected();
  createEffect(() => {
    if (!playing()) return;
    const timer = setTimeout(() => setStep(n => n + 1), Math.max(20, preview().duration));
    onCleanup(() => clearTimeout(timer));
  });

  function Thumbnail(p: { frame: ArtworkFrame }) {
    let canvas!: HTMLCanvasElement;
    createEffect(() => {
      canvas.width = props.width;
      canvas.height = props.height;
      const preview = paintSettings.previewSource?.(p.frame.source) ?? p.frame.source;
      renderPixelArtToCanvas(canvas.getContext("2d")!,
        pixelArtSourceWithCanvas(preview, props.width, props.height), p.frame.variables ?? {}, { allowPartial: true });
    });
    return <canvas ref={canvas} aria-hidden="true" />;
  }

  const update = (id: string, patch: Partial<ArtworkFrame>) =>
    props.onChange(props.frames.map(frame => frame.id === id ? { ...frame, ...patch } : frame));
  const replace = (frames: ArtworkFrame[], index: number) => {
    setPlaying(false);
    // Keep the selected index valid while deleting the final frame in a strip.
    if (index < props.index) props.onSelect(index);
    props.onChange(frames);
    props.onSelect(index);
  };
  const insert = (copy: boolean) => {
    const frames = props.frames.slice();
    const source = copy ? selected().source : encodePixelGrid({
      x: 0, y: 0, width: props.width, height: props.height, palette: ["#7e9cd8"],
      cells: Array(props.width * props.height).fill(0),
    });
    frames.splice(props.index + 1, 0, { ...selected(), id: crypto.randomUUID(), source,
      name: copy ? `${selected().name} copy` : `Frame ${frames.length + 1}` });
    replace(frames, props.index + 1);
  };
  const move = (delta: number) => {
    const frames = props.frames.slice();
    const dest = props.index + delta;
    frames.splice(dest, 0, ...frames.splice(props.index, 1));
    replace(frames, dest);
  };
  return <>
    <section class="dw-timeline" aria-label="Animation frames" onKeyDown={event => {
      if (event.target.closest("button") && (event.ctrlKey || event.metaKey) && !event.altKey &&
          event.key.toLowerCase() === "v" && paintSettings.clipboard[0]() && paintSettings.paste) {
        event.preventDefault();
        paintSettings.paste();
      }
    }}>
      <div class="dw-frame-preview"><Thumbnail frame={preview()} /></div>
      <button type="button" disabled={props.frames.length < 2} aria-label={playing() ? "Pause animation" : "Play animation"}
        onClick={() => { setStep(0); setPlaying(!playing()); }}>
        {playing() ? <Pause size={17} /> : <Play size={17} />}
      </button>
      <Show when={props.frames.length > 1}>
        <button type="button" aria-pressed={onion()} title="Overlay adjacent frames without changing the artwork"
          onClick={() => setOnion(!onion())}>Onion skin</button>
        <Show when={onion()}>
          <input type="range" aria-label="Onion skin opacity" min="5" max="80" step="5"
            value={opacity()} onInput={e => setOpacity(e.currentTarget.valueAsNumber)} />
        </Show>
      </Show>
      <div class="dw-frame-strip">
        <Index each={props.frames}>{(frame, i) =>
          <button type="button" aria-pressed={props.index === i} onClick={() => props.onSelect(i)}>
            <Thumbnail frame={frame()} />{frame().name || `Frame ${i + 1}`}
          </button>
        }</Index>
      </div>
      <Show when={!props.fixed}>
        <div class="dw-frame-tools">
          <button type="button" aria-label="Add frame" onClick={() => insert(false)}><Plus size={16} /></button>
          <button type="button" aria-label="Duplicate frame" onClick={() => insert(true)}><Copy size={16} /></button>
          <button type="button" aria-label="Move frame earlier" disabled={!props.index} onClick={() => move(-1)}><ArrowLeft size={16} /></button>
          <button type="button" aria-label="Move frame later" disabled={props.index === props.frames.length - 1} onClick={() => move(1)}><ArrowRight size={16} /></button>
          <button type="button" aria-label="Delete frame" disabled={props.frames.length === 1}
            onClick={() => replace(props.frames.filter((_, i) => i !== props.index), Math.max(0, props.index - 1))}><Trash2 size={16} /></button>
          <input aria-label="Frame name" value={selected().name} onInput={e => update(selected().id, { name: e.currentTarget.value })} />
          <label><input aria-label="Frame duration in milliseconds" type="number" min="20" max="60000"
            value={selected().duration} onChange={e => update(selected().id, { duration: Math.min(60000, Math.max(20, Number(e.currentTarget.value) || 150)) })} /> ms</label>
        </div>
      </Show>
    </section>
    <For each={[selected().id]}>{id =>
      <PixelScriptEditor paintSettings={paintSettings} source={selected().source} width={props.width} height={props.height}
        variableSuggestions={props.variableSuggestions} variables={selected().variables} onSourceChange={source => update(id, { source })} />
    }</For>
  </>;
}
