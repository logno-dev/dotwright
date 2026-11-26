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
