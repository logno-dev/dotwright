# dotwright-editor

Reusable SolidJS editor for PixelScript.

```tsx
import { PixelScriptEditor } from "dotwright-editor";
import "dotwright-editor/styles.css";

<PixelScriptEditor
  source={source()}
  width={48}
  height={48}
  variableSuggestions={[
    {name: "level", kind: "number", description: "Host-provided level"},
  ]}
  onSourceChange={setSource}
/>;
```

The host application owns persistence, metadata, runtime variables, and publishing. The package owns CodeMirror, preview rendering, drawing tools, paths, node editing, cuts, movement, rotation, pan, zoom, and the PixelScript reference.

## Pixel paint

Use **Opacity** below 100% to shade or highlight existing artwork. Brush, line,
shape and fill tools blend against the visible colors at stroke start and store
opaque RGB pixels. Empty pixels stay clear. Lift and paint again to build up
the effect. Blended pixels capture the current values of any color variables.

Switch from **Script & shapes** to **Pixel paint** to paint at native artwork resolution. The editor creates a compact palette-indexed `pixels` layer when the first stroke is committed, or edits the last existing pixel layer without changing scripted shapes.

Tools include square/round brushes (1–32 pixels), eraser, contiguous fill, palette eyedropper, line, outlined/filled rectangle and ellipse, rectangular selection and movement, pan, zoom, and an optional grid over a transparency checkerboard. Choose a hex color, a source color alias, or `$runtimeVariable`; host-provided color variables also appear as swatches.

Each stroke is a separate CodeMirror undo transaction. Use Undo/Redo or Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z. Escape cancels a stroke or deselects; Delete/Backspace clears selected pixels. Selections constrain brush, fill, and shape tools. Moving a selection replaces destination pixels; pixels moved outside the layer are clipped. Erasing reveals artwork underneath rather than cutting scripted shapes.

The layer keeps its original dimensions and offset if the host canvas is resized. Full multi-layer management and imported bitmap images are not part of this initial paint workspace.

## Frame editor

`FrameEditor` accepts a non-empty `frames: ArtworkFrame[]`, `index`, `width`,
`height`, `onChange(frames)` and `onSelect(index)`. Each frame has a unique
`id`, `name`, PixelScript `source`, `duration` in milliseconds and optional
`variables`. Hosts can set `fixed` to lock slots and `sequence` to an array
of frame indices for directional playback. Persist the frames together with
the canvas dimensions. Single-frame `PixelScriptEditor` remains available.

## Shared paint settings

`FrameEditor` keeps the active tool, paint color, opacity, brush size and shape, shape
fill, zoom and grid visibility across frame changes. Each editor has its own
settings by default. For a custom frame picker (such as an autotile editor),
call `const paintSettings = createPaintSettings()` once in the parent and pass
`paintSettings={paintSettings}` to each `PixelScriptEditor` or `FrameEditor`.
Pixel layers, selections and in-progress strokes remain local to each canvas.

For custom rendering, pass a pure display transform:

```ts
const paintSettings = createPaintSettings({
  previewSource: source => source.replaceAll("$accent", "#ffd080"),
});
```

This affects the script preview, paint canvas, frame thumbnails and playback.
The callback receives source that may include a `canvas` command or unfinished
edits. Return valid preview source when possible. The editor keeps the original
source for validation, editing, undo and save. Opacity samples the displayed RGB.
