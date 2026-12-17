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
