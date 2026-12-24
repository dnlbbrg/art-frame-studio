/** Sections of the panel, in navigation order. Routes live under the panel prefix. */
export type SectionId = "wall" | "frames" | "library" | "schedules" | "activity";

export interface Section {
  id: SectionId;
  icon: string;
  labelKey: string;
}

export const SECTIONS: readonly Section[] = [
  { id: "wall", icon: "wall", labelKey: "nav.wall" },
  { id: "frames", icon: "frames", labelKey: "nav.frames" },
  { id: "library", icon: "library", labelKey: "nav.library" },
  { id: "schedules", icon: "schedules", labelKey: "nav.schedules" },
  { id: "activity", icon: "activity", labelKey: "nav.activity" },
];

export type RouteId = SectionId | "settings" | "onboarding" | "kit";

export interface ParsedRoute {
  section: RouteId;
  /** Path segments after the section, for example `["AA0000000001"]` for `/frames/AA0000000001`. */
  params: string[];
  /** Normalised path starting with a slash. */
  path: string;
  /** Query parameters, for example `for` and `return` of the image editor. */
  query: Record<string, string>;
}

/** A segment as typed; one with a broken escape (`%`, `%FF`) stays raw instead of throwing while the panel renders. */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Parse `route.path` (relative to the panel prefix). Unknown paths fall back to the wall. */
export function parseRoute(path: string | undefined | null): ParsedRoute {
  const [beforeHash] = (path ?? "").split("#");
  const [raw, search = ""] = beforeHash!.split("?");
  const clean = raw!.replace(/\/+$/, "");
  const query = Object.fromEntries(new URLSearchParams(search));
  const parts = clean.split("/").filter(Boolean);
  const head = parts[0] ?? "wall";
  const known = [...SECTIONS.map((s) => s.id), "settings", "onboarding", "kit"] as string[];
  if (!known.includes(head)) return { section: "wall", params: [], path: "/wall", query: {} };
  return { section: head as RouteId, params: parts.slice(1).map(decodeSegment), path: `/${parts.join("/")}`, query };
}

/** True when both routes name the same page with the same query (the order of the parameters does not matter). */
export function sameRoute(a: ParsedRoute, b: ParsedRoute): boolean {
  const keys = Object.keys(a.query);
  return a.path === b.path && keys.length === Object.keys(b.query).length && keys.every((k) => a.query[k] === b.query[k]);
}

/** The integration's page in Home Assistant, where its reauth flow starts: the one target of every "Neu anmelden" action. */
export const REAUTH_HREF = "/config/integrations/integration/artframe_studio";

export function sectionHref(prefix: string, id: RouteId): string {
  return `${prefix}/${id}`;
}

/** Navigation order for sibling direction; settings sits after the sections. */
export const NAV_ORDER: readonly RouteId[] = ["wall", "frames", "library", "schedules", "activity", "settings", "onboarding", "kit"];

/**
 * The pages next to `route` in the navigation order (sections, then settings), the next one first:
 * where a page change most likely goes, so the outlet pre-renders them when idle. A detail's own
 * list comes before them: back is the likeliest step from a detail. Pure.
 */
export function neighbours(route: ParsedRoute): RouteId[] {
  const order = NAV_ORDER.slice(0, NAV_ORDER.indexOf("settings") + 1);
  const i = order.indexOf(route.section);
  if (i < 0) return [];
  const list = depthOf(route) > 0 ? [route.section] : [];
  return [...list, order[i + 1], order[i - 1]].filter((id): id is RouteId => !!id);
}

/**
 * How deep a route sits inside its section. Only a frame detail is a page of its own below its
 * list; library image routes stay inside the library view (its viewer is an overlay) and a wall
 * place is a tab of the wall, so both stay at depth 0.
 */
function depthOf(route: ParsedRoute): number {
  return route.section === "frames" && route.params[0] ? 1 : 0;
}

/**
 * Pages that keep the delivery dock clear themselves and run their ground under it (see the main
 * styles): the wall and a frame's detail page. Every other page ends above the dock strip.
 */
export const ownsDock = (route: ParsedRoute): boolean => route.section === "wall" || (route.section === "frames" && !!route.params[0]);

/** The image editor route (`library/<id>/studio`): one layout for every size, a focused mode without the shell chrome. */
export function isEditorRoute(route: ParsedRoute): boolean {
  return route.section === "library" && route.params.at(-1) === "studio";
}

/**
 * Layer identity of a route: one layer per section and one for the frame detail. Every frame shares the
 * detail's layer, so the switcher changes the frame in place (the detail morphs its stage) instead of
 * pushing a second page over the first.
 */
export function layerKey(route: ParsedRoute): string {
  return route.section === "frames" && route.params[0] ? "frames/detail" : route.section;
}

export type NavDirection = "none" | "forward" | "back" | "push" | "pop" | "replace";

/**
 * Direction of a page change. History sequence numbers win when both sides
 * have one (browser back and forward, also after a reload); otherwise depth inside the section and
 * then the nav order decide. Pure.
 */
export function classify(input: { from: ParsedRoute | null; to: ParsedRoute; fromSeq?: number | null; toSeq?: number | null }): NavDirection {
  const { from, to, fromSeq, toSeq } = input;
  if (!from) return "none";
  if (layerKey(from) === layerKey(to)) return "none";
  const same = from.section === to.section;
  const seqKnown = typeof fromSeq === "number" && typeof toSeq === "number" && fromSeq !== toSeq;
  const backwards = seqKnown && (toSeq as number) < (fromSeq as number);
  if (same) {
    // depth decides inside a section (a link from a detail up to its list is a pop, too);
    // between two pages of the same depth the history order does
    const dt = depthOf(to) - depthOf(from);
    if (dt !== 0) return dt > 0 ? "push" : "pop";
    return seqKnown ? (backwards ? "pop" : "push") : "replace";
  }
  if (seqKnown) return backwards ? "back" : "forward";
  return NAV_ORDER.indexOf(to.section) >= NAV_ORDER.indexOf(from.section) ? "forward" : "back";
}

/**
 * The navigation item a section marks: its own, the wall for the first run (it opens from the wall
 * and sets the walls up, so the bar never shows no place at all), none for settings and the kit.
 */
export function navItemFor(section: RouteId): SectionId | "" {
  if (section === "onboarding") return "wall";
  return SECTIONS.some((s) => s.id === section) ? (section as SectionId) : "";
}

/**
 * The navigation item that is current for a route: derived from the route only, so deep links,
 * reloads, back and forward and sub pages all mark the right item.
 */
export function navCurrent(route: ParsedRoute): SectionId | "" {
  return navItemFor(route.section);
}
