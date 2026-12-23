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

Use `createPaintSettings({ alphaMode: () => true })` to replace **Opacity**
with **Pixel alpha**. The brush sets each pixel's own alpha, including over
transparent space. A 30% `$glow` stroke stores `$glow@30`. Use the eraser
for fully transparent cells. Picking, moving and copying preserve the alpha.

Use **Opacity** below 100% to shade or highlight existing artwork. Brush, line,
shape and fill tools blend against the visible colors at stroke start and store
opaque RGB pixels. Empty pixels stay clear. Lift and paint again to build up
the effect. Blended pixels capture the current values of any color variables.

Switch from **Script & shapes** to **Pixel paint** to paint at native artwork resolution. The editor creates a compact palette-indexed `pixels` layer when the first stroke is committed, or edits the last existing pixel layer without changing scripted shapes.

Tools include square/round brushes (1–32 pixels), eraser, contiguous fill, palette eyedropper, line, outlined/filled rectangle and ellipse, rectangular selection and movement, pan, zoom, and an optional grid over a transparency checkerboard. Choose a hex color, a source color alias, or `$runtimeVariable`; host-provided color variables also appear as swatches.

Each stroke is a separate CodeMirror undo transaction. Use Undo/Redo or Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z. Escape cancels a stroke or deselects; Delete/Backspace clears selected pixels. Selections constrain brush, fill, and shape tools. Moving a selection replaces destination pixels; pixels moved outside the layer are clipped. Erasing reveals artwork underneath rather than cutting scripted shapes.

The layer keeps its original dimensions and offset if the host canvas is resized. Full multi-layer management and imported bitmap images are not part of this initial paint workspace.

## Frame editor

Pixel paint shortcuts: **B** brush, **E** eraser, **G** fill, **I** eyedropper, **L** line, **R** rectangle, **U** ellipse, **M** select, **V** move, **H** pan, and **[** / **]** for brush size. Fit resizes the canvas view with the workspace. Clean palette removes duplicate and unused inks in one undoable edit.

Toggle **Onion skin** to overlay adjacent frames at adjustable opacity while painting. Overlays are separate canvases and never enter sampling, saved artwork or thumbnails.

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
Select a rectangle and use **Copy selection** (Cmd/Ctrl+C), switch frames,
then **Paste selection** (Cmd/Ctrl+V). The clipboard lives in the paint settings.
Paste uses the original coordinates or the destination selection's top left.
Transparent gaps preserve existing pixels, and palette variables stay editable.
Drag the pasted region to reposition it, then press Escape to deselect.

## Artwork attributes

Pass the same `paintSettings` to `ArtworkWorkspace` and its editor to dock the live preview and scrolling palette in the Paint tab. Set `paintSettings.fit[1](true)` for automatic initial zoom. Supply `tabs` as `{ label, when?: () => boolean, content: () => JSX.Element }[]` for host-specific panels. `tab` and `onTabChange` allow controlled selection.

For spatial templates, `FrameTemplate` accepts `title`, `columns`, `cells` (an array of `[id, label]` pairs with `null` for gaps), `selected`, `select(id)` and `thumbnail(id)`. Use the same ID in several grids to share a center tile. The host owns frame sources, generation and persistence.

Wrap a `PixelScriptEditor` or `FrameEditor` in `ArtworkWorkspace`. Define the
fields once and bind them to the host's artwork record. The host saves the
attributes alongside the source, so they can follow an asset or a single frame.

```tsx
const fields: ArtworkAttribute[] = [
  { type: "text", label: "Name", value: () => asset.name, onChange: name => setAsset("name", name) },
  { type: "checkbox", label: "Solid", value: () => asset.solid, onChange: solid => setAsset("solid", solid) },
  { type: "range", label: "Height", min: 1, max: 16, when: () => asset.solid,
    value: () => asset.height, onChange: height => setAsset("height", height) },
];
return <ArtworkWorkspace title={asset.name} attributes={fields} actions={<button onClick={save}>Save</button>}>
  <PixelScriptEditor {...editorProps} />
</ArtworkWorkspace>;
```

`number`, `color` and `select` are also supported. Select options are an accessor
returning `{ value, label }[]`. Use `inspector` for extra JSX or grouped
`<ArtworkFields fields={fields} />`. `open` and `onOpenChange` control visibility.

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
