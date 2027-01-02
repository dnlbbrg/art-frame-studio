import { css, html, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { customElement } from "../define";
import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import {
  ArrowLeft,
  ArrowUpRight,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  BatteryWarning,
  Bug,
  CalendarClock,
  CalendarDays,
  Camera,
  Cast,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Clock,
  Copy,
  Crop,
  Download,
  Ellipsis,
  Eraser,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  Folder,
  FolderPlus,
  Frame,
  HardDriveDownload,
  History,
  House,
  ImageOff,
  Image,
  Images,
  Info,
  ListOrdered,
  Lock,
  Maximize,
  Maximize2,
  Menu,
  Minimize,
  Minus,
  Moon,
  Move,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  Redo2,
  Repeat,
  RotateCw,
  Save,
  Search,
  Settings2,
  Shuffle,
  SlidersHorizontal,
  SquareCheck,
  Timer,
  ToggleRight,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  User,
  Wifi,
  WifiOff,
  X,
} from "lucide";
import { AfElement, baseStyles } from "../styles/base";

type IconNode = [tag: string, attrs: Record<string, string | number | undefined>][];

/** Fixed mapping of icon names to glyphs; use these names only. */
const ICONS: Record<string, IconNode> = {
  wall: Frame,
  frames: RectangleVertical,
  library: Images,
  schedules: CalendarClock,
  activity: History,
  settings: Settings2,
  upload: Upload,
  /* a picture going onto a screen: no arrow at all, so it never reads as a link out of the app
     (an arrow out of a square and a paper plane both read as "external link") */
  send: Cast,
  external: ArrowUpRight,
  next: ChevronRight,
  previous: ChevronLeft,
  "chevron-down": ChevronDown,
  edit: Move,
  fullscreen: Maximize,
  /* the editor's overview and reset, and its two mirror axes (Lucide v1 swapped the flip names: named by what they do) */
  "maximize-2": Maximize2,
  eraser: Eraser,
  "mirror-lr": FlipVertical2,
  "mirror-tb": FlipHorizontal2,
  "fullscreen-exit": Minimize,
  select: SquareCheck,
  album: Folder,
  /* what a frame shows: a still picture, a random order, a fixed order, what fits the day */
  still: Image,
  shuffle: Shuffle,
  ordered: ListOrdered,
  fitting: CalendarDays,
  download: Download,
  trash: Trash2,
  pin: Pin,
  "pin-off": PinOff,
  restore: Undo2,
  /* the full battery: the plain Battery glyph is an empty outline and read as "flat" (LIVE3) */
  battery: BatteryFull,
  "battery-full": BatteryFull,
  "battery-medium": BatteryMedium,
  "battery-low": BatteryLow,
  "battery-warning": BatteryWarning,
  online: Wifi,
  offline: WifiOff,
  rotate: RotateCw,
  close: X,
  more: Ellipsis,
  search: Search,
  media: HardDriveDownload,
  copy: Copy,
  pause: Pause,
  play: Play,
  timer: Timer,
  "image-off": ImageOff,
  check: Check,
  menu: Menu,
  minus: Minus,
  plus: Plus,
  "plus-small": Plus,
  "chevron-up": ChevronUp,
  back: ArrowLeft,
  undo: Undo2,
  redo: Redo2,
  lock: Lock,
  info: Info,
  /* a help link: opens the guide of a topic (af-help) */
  question: CircleHelp,
  camera: Camera,
  crop: Crop,
  sliders: SlidersHorizontal,
  pencil: Pencil,
  eye: Eye,
  alert: TriangleAlert,
  bug: Bug,
  clock: Clock,
  "folder-plus": FolderPlus,
  portrait: RectangleVertical,
  landscape: RectangleHorizontal,
  save: Save,
  /* the one glyph for asleep */
  moon: Moon,
  /* conditions and repeating times of a slideshow: who is home, a switch, a rhythm */
  home: House,
  person: User,
  toggle: ToggleRight,
  repeat: Repeat,
} as Record<string, IconNode>;

/**
 * Icons with a chosen form: our own paths in the body/detail grammar. `.b` is the body,
 * filled with the ink when `filled`; `.d` a detail, drawn in `--af-icon-cut` (the host's surface) when `filled`;
 * `.r` always a line; `.h` always filled. At rest every shape is an outline. Other icons ignore `filled`.
 */
const FILLED: Record<string, string> = {
  wall: '<rect class="b" x="3" y="6" width="7.5" height="10" rx="1"/><rect class="b" x="13.5" y="4" width="7.5" height="9" rx="1"/><path class="r" d="M3 20.5h18"/>',
  frames: '<rect class="b" x="5.5" y="3" width="13" height="18" rx="1"/><rect class="d" x="8.75" y="6.25" width="6.5" height="9.5"/>',
  library: '<rect class="b" x="3" y="4.5" width="18" height="15" rx="1.5"/><path class="d" d="M5 17l4.5-4.5 3.5 3.5 2.5-2.5 3.5 3.5"/><circle class="d" cx="15.5" cy="9" r="1.5"/>',
  schedules: '<rect class="b" x="3.5" y="5.5" width="17" height="15" rx="1.5"/><path class="r" d="M8 3v4.5M16 3v4.5"/><path class="d" d="M3.5 10.5h17M8 14.5h2M14 14.5h2M8 17.5h2"/>',
  activity: '<circle class="b" cx="12" cy="12" r="8.5"/><path class="d" d="M12 7.5V12l3 2"/>',
  help: '<path class="r" d="M12 4v16M8.5 20h7M5 7h14"/><path class="b" d="M5 7 2.5 13a2.5 2.5 0 0 0 5 0z"/><path class="b" d="M19 7l-2.5 6a2.5 2.5 0 0 0 5 0z"/>',
  strength: '<path class="b" d="M3.5 16.5a8.5 8.5 0 1 1 17 0z"/><path class="d" d="M12 16.5l3.5-5"/>',
  exposure: '<circle class="b" cx="12" cy="12" r="8.5"/><path class="d" d="M12 3.5 15 10M20.3 10.2 13.5 15M15.5 19.8 9 14.5M4 15l5.7-5.5M5.6 6.2l6.9 1.9"/>',
  contrast: '<circle class="b" cx="12" cy="12" r="8.5"/><path class="h" d="M12 3.5a8.5 8.5 0 0 1 0 17z"/><path class="cut" d="M12 5.5a6.5 6.5 0 0 0 0 13z"/>',
  highlights: '<circle class="b" cx="12" cy="12" r="4"/><path class="r" d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  shadows: '<path class="b" d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/>',
  saturation: '<path class="b" d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z"/>',
  warmth: '<path class="b" d="M9.5 14.2V5.5a2.5 2.5 0 0 1 5 0v8.7a4 4 0 1 1-5 0z"/><path class="d" d="M12 9v7"/>',
  sharpness: '<path class="r" d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle class="b" cx="12" cy="12" r="3"/>',
  formats: '<rect class="b" x="2.5" y="8" width="11" height="8" rx="1"/><rect class="r" x="15.5" y="5" width="6" height="14" rx="1"/>',
  star: '<path class="b" d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  folder: '<path class="b" d="M3.5 6.5a1 1 0 0 1 1-1h4.6l2 2.2h8.4a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>',
  trash: '<path class="r" d="M4 6.5h16M9.5 6.5V4.5h5v2"/><path class="b" d="M6 6.5l1 13h10l1-13z"/><path class="d" d="M10.5 10v6M13.5 10v6"/>',
};

export type IconName = keyof typeof ICONS | string;

/** Whether the shared set has an icon of that name (views never draw their own). */
export function hasIcon(name: string): boolean {
  return name in ICONS || name in FILLED;
}

/** Lucide geometry behind a name, for tests and for the kit page. */
export function iconNode(name: string): IconNode | undefined {
  return ICONS[name];
}

/** Battery icon for a level. */
export function batteryIcon(percent: number): string {
  if (percent >= 70) return "battery-full";
  if (percent >= 30) return "battery-medium";
  if (percent >= 15) return "battery-low";
  return "battery-warning";
}

function toMarkup(node: IconNode): string {
  // Static icon geometry from the lucide package, never user input.
  return node
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${String(v)}"`)
          .join(" ")}/>`,
    )
    .join("");
}

/**
 * Icon from the Lucide set, 20 px by default (`--af-icon-size`), `currentColor`. The stroke follows `--af-icon-stroke`
 * (1.75, 1.5 at the 22 px phone size), so every icon of a size draws the same line; `stroke-width` overrides it for one
 * glyph only.
 */
@customElement("af-icon")
export class AfIcon extends AfElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        flex: none;
        width: var(--af-icon-px, var(--af-icon-size));
        height: var(--af-icon-px, var(--af-icon-size));
      }
      svg {
        width: 100%;
        height: 100%;
        fill: none;
        stroke: currentColor;
        stroke-width: var(--af-icon-stroke-own, var(--af-icon-stroke, 1.75));
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .h {
        fill: currentColor;
        stroke: none;
      }
      .cut {
        display: none;
      }
      :host([filled]) .b {
        fill: currentColor;
      }
      :host([filled]) .d {
        stroke: var(--af-icon-cut);
      }
      :host([filled]) .cut {
        display: inline;
        fill: var(--af-icon-cut);
        stroke: none;
      }
    `,
  ];

  @property() name: IconName = "";
  /** Pixel size; defaults to the token. */
  @property({ type: Number }) size?: number;
  /** One glyph's own stroke; unset, the icon follows `--af-icon-stroke`. */
  @property({ type: Number, attribute: "stroke-width" }) strokeWidth?: number;
  /** The chosen form: body filled with the ink, details cut out in the host's surface (`--af-icon-cut`). */
  @property({ type: Boolean, reflect: true }) filled = false;

  override updated(): void {
    if (this.size) this.style.setProperty("--af-icon-px", `${this.size}px`);
    else this.style.removeProperty("--af-icon-px");
    if (this.strokeWidth) this.style.setProperty("--af-icon-stroke-own", String(this.strokeWidth));
    else this.style.removeProperty("--af-icon-stroke-own");
  }

  override render(): TemplateResult {
    const own = FILLED[this.name];
    const node = ICONS[this.name];
    return html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${own ? unsafeSVG(own) : node ? unsafeSVG(toMarkup(node)) : null}</svg>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "af-icon": AfIcon;
  }
}
