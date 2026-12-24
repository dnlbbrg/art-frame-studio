import { ContextProvider } from "@lit/context";
import type { LitElement } from "lit";
import type { SleepPlan } from "../../src/api/contract";
import { sizeContext } from "../../src/data/layout";
import { createMockTransport } from "../../src/data/mock";
import { Store, storeContext } from "../../src/data/store";
import { ApiError, type Transport } from "../../src/data/transport";
import { setLanguage } from "../../src/i18n";
import { parseRoute } from "../../src/nav";
import "../../src/views/schedules/schedules-view";

/** The fields of a sent command this file reads. */
type SentPayload = { plan: SleepPlan };

export const NOW = Date.UTC(2026, 11, 10, 12);
/** The sheet writes and previews this long after the last edit (APPLY_MS 300 in sleep-editor.ts). */
export const APPLIED = 400;

export const settle = async (el: { updateComplete: Promise<unknown> }, rounds = 6): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await el.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
  }
};
export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const q = <T extends Element = HTMLElement>(el: Element, sel: string): T | null => el.shadowRoot?.querySelector<T>(sel) ?? null;
export const qa = <T extends Element = HTMLElement>(el: Element, sel: string): T[] => [...(el.shadowRoot?.querySelectorAll<T>(sel) ?? [])];
export const text = (el: Element): string => (el.shadowRoot?.textContent ?? "").replace(/\s+/g, " ");
export const button = (root: Element, label: string | RegExp): HTMLElement | undefined =>
  qa(root, "af-button").find((b) => (typeof label === "string" ? b.textContent!.trim() === label : label.test(b.textContent!)));

export async function mount(fixture: string, opts: { path?: string; fail?: string[]; hold?: { type: string; until: Promise<void> } } = {}) {
  setLanguage("de", "24");
  const sent: { type: string; payload: SentPayload }[] = [];
  const mock = createMockTransport({ delayScale: 0, fixture, now: () => NOW });
  const transport: Transport = {
    ...mock,
    call: (async (type: string, payload: unknown) => {
      sent.push({ type, payload: payload as SentPayload });
      if (opts.hold?.type === type) await opts.hold.until;
      if (opts.fail?.includes(type)) throw new ApiError("refused", "timeout");
      return mock.call(type as never, payload as never);
    }) as Transport["call"],
    subscribe: mock.subscribe,
  };
  const store = new Store({ now: () => NOW });
  await store.start(transport);
  const host = document.createElement("div");
  new ContextProvider(host, { context: storeContext, initialValue: store });
  new ContextProvider(host, { context: sizeContext, initialValue: "wide" });
  const view = document.createElement("af-view-schedules") as LitElement & { route?: unknown };
  view.route = parseRoute(opts.path ?? "/schedules");
  host.append(view);
  document.body.append(host);
  await settle(view);
  const section = q<LitElement>(view, "af-sleep-section")!;
  await settle(section);
  const navigated: string[] = [];
  view.addEventListener("af-navigate", (e) => navigated.push((e as CustomEvent<string>).detail));
  const writes = (type: string) => sent.filter((s) => s.type === `artframe_studio/sleep/${type}`);
  return { view, section, store, sent, writes, navigated };
}

export type Mounted = Awaited<ReturnType<typeof mount>>;

/** Opens the sheet of a new plan with "Ruhezeit anlegen" in the section head. */
export async function openNew(m: Mounted): Promise<LitElement> {
  button(m.section, "Ruhezeit anlegen")!.click();
  return sheet(m);
}

/** Opens the sheet of the stored plan in row `index` with a click on the row. */
export async function openRow(m: Mounted, index: number): Promise<LitElement> {
  const row = qa(m.section, "af-sleep-plan-row")[index]!;
  await settle(row as unknown as LitElement);
  q(q(row, "af-list-item")!, "button.row")!.click();
  return sheet(m);
}

async function sheet(m: Mounted): Promise<LitElement> {
  await settle(m.section);
  const ed = q<LitElement>(m.section, "af-sleep-editor")!;
  await settle(ed);
  return ed;
}

/** Types into an af-field like a person: the input event per keystroke result, then focus leaves the field. */
export async function type(ed: LitElement, field: Element, value: string): Promise<void> {
  const input = q<HTMLInputElement>(field, "input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(ed);
  input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
  await settle(ed);
}

export const field = (ed: LitElement, label: string, index = 0): HTMLElement => qa(ed, `af-field[label="${label}"]`)[index]!;
export const dayLabels = (ed: LitElement, win = 0): string[] =>
  [...qa(ed, ".win")[win]!.querySelector("af-weekdays")!.shadowRoot!.querySelectorAll<HTMLElement>(".day[aria-pressed='true']")].map((d) => d.getAttribute("aria-label")!);
/** The delete button is held, not clicked: the event its finished hold fires. */
export const holdDelete = (ed: LitElement): void => {
  q(ed, "af-hold-button")!.dispatchEvent(new CustomEvent("af-hold", { bubbles: true, composed: true }));
};
export const footer = (ed: LitElement, label: string): HTMLElement => qa(ed, "[slot=footer] af-button").find((b) => b.textContent!.trim() === label)!;
export const isOpen = (ed: LitElement): boolean => ed.hasAttribute("open") || (ed as unknown as { open: boolean }).open;
export const lastPlan = (m: Mounted): SleepPlan => m.writes("plan_upsert").at(-1)!.payload.plan as SleepPlan;
