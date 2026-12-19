import { createSignal, createUniqueId, For, Show, type JSX } from "solid-js";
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
  actions?: JSX.Element;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/** Keep the inspector outside the keyed editor so switching frames retains focus. */
export function ArtworkWorkspace(props: ArtworkWorkspaceProps) {
  const id = createUniqueId();
  const [expanded, setExpanded] = createSignal(true);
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
        <SlidersHorizontal size={15} /> Attributes
      </button>
      {props.actions}
    </header>
    <div class="dw-workspace-body">
      <div class="dw-workspace-canvas">{props.children}</div>
      <aside id={id} class="dw-inspector" aria-label="Artwork attributes" hidden={!open()}>
        <Show when={props.attributes}><ArtworkFields fields={props.attributes!} /></Show>
        {props.inspector}
      </aside>
    </div>
  </div>;
}
