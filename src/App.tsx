import { createEffect, createSignal, For, Show } from "solid-js";
import { Copy, FilePlus2, Pencil, Trash2 } from "lucide-solid";
import PixelArtEditor from "./components/PixelArtEditor";
import { pixelArtSourceWithCanvas, renderPixelArtToCanvas } from "dotwright-pixelscript";
import type { DotwrightFile } from "./types";

const STORAGE_KEY = "dotwright.files.v1";

const starterSource = `// Dotwright PixelScript
color ink #1f1f28
color bloom #ff5d8f
color shine #dcd7ba

rect 8 8 32 32 ink
circle 24 22 10 bloom
rect 20 18 3 3 shine
rect 27 18 3 3 shine`;

const makeFile = (name = "Untitled artwork", width = 48, height = 48): DotwrightFile => {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name,
    width,
    height,
    source: starterSource,
    createdAt: now,
    updatedAt: now,
  };
};

const loadFiles = (): DotwrightFile[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

function FileThumbnail(props: { file: DotwrightFile }) {
  let canvas!: HTMLCanvasElement;

  createEffect(() => {
    const width = Math.max(1, props.file.width);
    const height = Math.max(1, props.file.height);
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.imageSmoothingEnabled = false;
    renderPixelArtToCanvas(
      context,
      pixelArtSourceWithCanvas(props.file.source, width, height),
      {},
      { allowPartial: true },
    );

    const scale = Math.min(190 / width, 112 / height);
    canvas.style.width = `${Math.max(1, Math.round(width * scale))}px`;
    canvas.style.height = `${Math.max(1, Math.round(height * scale))}px`;
  });

  return <canvas ref={canvas} class="file-thumbnail-canvas" aria-hidden="true" />;
}

export default function App() {
  const initial = loadFiles();
  const [files, setFiles] = createSignal<DotwrightFile[]>(initial.length ? initial : [makeFile("Welcome to Dotwright")]);
  const [activeId, setActiveId] = createSignal<string | null>(null);
  const [deleteId, setDeleteId] = createSignal<string | null>(null);

  const persist = (next: DotwrightFile[]) => {
    setFiles(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };

  if (!initial.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(files()));

  const createFile = () => {
    const file = makeFile();
    persist([file, ...files()]);
    setActiveId(file.id);
  };

  const duplicateFile = (file: DotwrightFile) => {
    const now = Date.now();
    const duplicate = {
      ...file,
      id: crypto.randomUUID(),
      name: `${file.name} copy`,
      createdAt: now,
      updatedAt: now,
    };
    persist([duplicate, ...files()]);
    setActiveId(duplicate.id);
  };

  const saveFile = (saved: DotwrightFile) => {
    persist(files().map((file) => file.id === saved.id ? saved : file));
  };

  const removeFile = (id: string) => {
    persist(files().filter((file) => file.id !== id));
    setDeleteId(null);
    if (activeId() === id) setActiveId(null);
  };

  return (
    <Show
      when={activeId()}
      keyed
      fallback={
        <main class="library-shell">
          <header class="site-header">
            <div class="brand-mark" aria-hidden="true">
              <i /><i /><i /><i />
            </div>
            <div>
              <span class="eyebrow">Code-driven pixel art</span>
              <h1>Dotwright</h1>
              <p>Write pixels. Shape paths. Keep everything local.</p>
            </div>
            <button class="primary-action" onClick={createFile}>
              <FilePlus2 size={17} />
              New artwork
            </button>
          </header>

          <section class="library-intro">
            <div>
              <span class="eyebrow">Your workshop</span>
              <h2>Local files</h2>
            </div>
            <p>
              Files stay in this browser. Open one to edit its PixelScript and export a native-resolution PNG.
            </p>
          </section>

          <section class="file-grid" aria-label="Local artwork files">
            <For each={files()} fallback={
              <div class="empty-library">
                <h3>No artwork yet</h3>
                <p>Create a file and place your first pixels.</p>
                <button class="primary-action" onClick={createFile}><FilePlus2 size={17} /> New artwork</button>
              </div>
            }>
              {(file) => (
                <article class="file-card">
                  <button class="file-open" onClick={() => setActiveId(file.id)}>
                    <div class="file-preview" aria-hidden="true">
                      <span>{file.width} × {file.height} · {file.frames?.length ?? 1} frames</span>
                      <FileThumbnail file={file} />
                    </div>
                    <div>
                      <h3>{file.name}</h3>
                      <p>Edited {new Date(file.updatedAt).toLocaleDateString()}</p>
                    </div>
                  </button>
                  <div class="file-actions">
                    <button onClick={() => setActiveId(file.id)}><Pencil size={14} /> Edit</button>
                    <button onClick={() => duplicateFile(file)}><Copy size={14} /> Duplicate</button>
                    <button class="danger" onClick={() => setDeleteId(file.id)}><Trash2 size={14} /> Delete</button>
                  </div>
                  <Show when={deleteId() === file.id}>
                    <div class="delete-check">
                      <span>Delete this local file?</span>
                      <button onClick={() => setDeleteId(null)}>Keep</button>
                      <button class="danger" onClick={() => removeFile(file.id)}>Delete</button>
                    </div>
                  </Show>
                </article>
              )}
            </For>
          </section>
        </main>
      }
    >
      {(id) => {
        const file = files().find((entry) => entry.id === id);
        return file
          ? (
              <PixelArtEditor
                file={file}
                onClose={() => setActiveId(null)}
                onSave={saveFile}
              />
            )
          : null;
      }}
    </Show>
  );
}
