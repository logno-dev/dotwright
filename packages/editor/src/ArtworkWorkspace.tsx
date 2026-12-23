import { createSignal, createUniqueId, For, onCleanup, Show, type JSX } from "solid-js";
import type { PaintSettings } from "./PixelPaintEditor";
import { SlidersHorizontal } from "lucide-solid";

type Binding<T> = { value: () => T; onChange: (value: T) => void };
export type ArtworkAttribute = {
  label: string;
  when?: () => boolean;
  disabled?: () => boolean;
  help?: string;
} & (
  | ({ type: "text" | "color"; maxLength?: number; readOnly?: () => boolean } & Binding<string>)
  | ({ type: "select"; options: () => readonly { value: string; label: string }[] } & Binding<string>)
  | ({ type: "number" | "range"; min?: number; max?: number; step?: number } & Binding<number>)
  | ({ type: "checkbox" } & Binding<boolean>)
);

function control(field: ArtworkAttribute) {
  const disabled = () => field.disabled?.() ?? false;
  switch (field.type) {
    case "checkbox":
      return <input type="checkbox" checked={field.value()} disabled={disabled()}
        onChange={e => field.onChange(e.currentTarget.checked)} />;
    case "select":
      return <select disabled={disabled()} onChange={e => field.onChange(e.currentTarget.value)}>
        <For each={field.options()}>{item =>
          <option value={item.value} selected={item.value === field.value()}>{item.label}</option>
        }</For>
      </select>;
    case "number":
    case "range":
      return <input type={field.type} value={field.value()} disabled={disabled()}
        min={field.min} max={field.max} step={field.step}
        onInput={e => {
          const input = e.currentTarget;
          if (input.validity.valid && Number.isFinite(input.valueAsNumber)) field.onChange(input.valueAsNumber);
        }} onBlur={e => e.currentTarget.value = String(field.value())} />;
    default:
      return <input type={field.type} value={field.value()} disabled={disabled()}
        maxLength={field.maxLength} readOnly={field.readOnly?.()}
        onInput={e => field.onChange(e.currentTarget.value)} />;
  }
}

/** Define descriptors once. Accessors follow the host's active artwork or frame. */
export function ArtworkFields(props: { fields: readonly ArtworkAttribute[] }) {
  return <div class="dw-fields">
    <For each={props.fields}>{field =>
      <Show when={field.when?.() ?? true}>
        <label classList={{ "dw-check": field.type === "checkbox" }}>
          <span>{field.label}</span>
          {control(field)}
          <Show when={field.type === "range"}><span>{field.value()}</span></Show>
        </label>
        <Show when={field.help}><small>{field.help}</small></Show>
      </Show>
    }</For>
  </div>;
}

export type ArtworkWorkspaceProps = {
  title: string;
  children: JSX.Element;
  attributes?: readonly ArtworkAttribute[];
  /** Additional host-specific sections, e.g. previews or version history. */
  inspector?: JSX.Element;
  paintSettings?: PaintSettings;
  tabs?: readonly { label: string; when?: () => boolean; content: () => JSX.Element }[];
  tab?: string;
  onTabChange?: (tab: string) => void;
  actions?: JSX.Element;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/** Keep the inspector outside the keyed editor so switching frames retains focus. */
export function ArtworkWorkspace(props: ArtworkWorkspaceProps) {
  const id = createUniqueId();
  const [expanded, setExpanded] = createSignal(typeof window === "undefined" || window.innerWidth > 850);
  const [tab, setTab] = createSignal(props.paintSettings ? "Paint" : "Attributes");
  const labels = () => [
    ...(props.paintSettings ? ["Paint"] : []),
    ...(props.attributes || !props.tabs ? ["Attributes"] : []),
    ...(props.tabs ?? []).filter(t => !t.when || t.when()).map(t => t.label),
  ];
  const active = () => labels().includes(props.tab ?? tab()) ? props.tab ?? tab() : labels()[0];
  const settings = props.paintSettings;
  onCleanup(() => settings?.dock[1](undefined));
  const open = () => props.open ?? expanded();
  const toggle = () => {
    const next = !open();
    setExpanded(next);
    props.onOpenChange?.(next);
  };
  return <div class="dw-workspace">
    <header class="dw-workspace-bar">
      <strong title={props.title}>{props.title}</strong>
      <button type="button" class="dw-inspect" aria-expanded={open()} aria-controls={id} onClick={toggle}>
        <SlidersHorizontal size={15} /> {settings ? "Inspector" : "Attributes"}
      </button>
      {props.actions}
    </header>
    <div class="dw-workspace-body">
      <div class="dw-workspace-canvas">{props.children}</div>
      <aside id={id} class="dw-inspector" aria-label="Artwork attributes" hidden={!open()}>
        <Show when={labels().length > 1}>
          <nav class="dw-tabs" aria-label="Inspector sections">
            <For each={labels()}>{label =>
              <button type="button" aria-pressed={active() === label}
                onClick={() => { setTab(label); props.onTabChange?.(label); }}>{label}</button>
            }</For>
          </nav>
        </Show>
        <Show when={settings}>
          <div class="dw-tab-content dw-paint-dock" hidden={active() !== "Paint"} ref={el => settings!.dock[1](el)} />
        </Show>
        <div class="dw-tab-content" hidden={active() !== "Attributes"}>
          <Show when={props.attributes}><ArtworkFields fields={props.attributes!} /></Show>
          {props.inspector}
        </div>
        <For each={props.tabs}>{t => <Show when={!t.when || t.when()}>
          <div class="dw-tab-content" hidden={active() !== t.label}>{t.content()}</div>
        </Show>}</For>
      </aside>
    </div>
  </div>;
}

/** Spatial frame templates. Null cells leave gaps; repeated IDs share one frame. */
export function FrameTemplate<T extends string | number>(props: {
  title: string;
  columns: number;
  cells: readonly (readonly [T, string] | null)[];
  selected: T;
  select: (id: T) => void;
  thumbnail: (id: T) => JSX.Element;
}) {
  return <div class="dw-template" role="group" aria-label={props.title}
    style={{ "grid-template-columns": `repeat(${props.columns}, minmax(0, 48px))` }}>
    <strong>{props.title}</strong>
    <For each={props.cells}>{cell => cell ?
      <button type="button" aria-label={cell[1]} title={cell[1]} aria-pressed={props.selected === cell[0]}
        onClick={() => props.select(cell[0])}>{props.thumbnail(cell[0])}</button> : <span />}</For>
  </div>;
}
