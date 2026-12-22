/** The mock transport's answers about the fitting slideshow, split from mock.ts. Its choice follows the backend's rules closely enough to show every wording. */
import type { Album, CommandMap, DayTime, FitReason, FrameEntry, ImageEntry, InsightsState, Occasion, OwnDay, Season } from "../api/contract";
import type { MockData } from "./fixtures";
import { NO_INSIGHTS } from "./store-insights";
import { ApiError } from "./transport";

interface MockReading {
  seasons?: Season[];
  times?: DayTime[];
  occasions?: Occasion[];
  /** ISO local time the picture was taken. */
  taken?: string;
}

/** What a fixture knows about its pictures, by image id, and how the look ahead behaves. */
export interface MockFitting {
  readings: Record<string, MockReading>;
  preview?: "pending" | "fails";
}

interface Host {
  data: Pick<MockData, "bootstrap" | "fitting">;
  images: () => ImageEntry[];
  albums: () => Album[];
  frames: () => FrameEntry[];
  now: () => number;
  push: (next: InsightsState) => void;
}

const seasonOf = (month: number): Season => (["winter", "spring", "summer", "autumn"] as const)[Math.floor((month % 12) / 3)]!;
const timeOf = (hour: number): DayTime => (hour < 5 || hour >= 22 ? "night" : hour < 10 ? "morning" : hour < 17 ? "day" : "evening");

/** The occasions of a date. shortcut: Easter is left out, add its computus when a lab state needs it. */
function occasionsOf(month: number, day: number): Occasion[] {
  const at = month * 100 + day;
  if (at >= 1201 && at <= 1226) return ["christmas"];
  if (at >= 1230 || at === 101) return ["new_year"];
  if (at === 214) return ["valentine"];
  return at >= 1025 && at <= 1031 ? ["halloween"] : [];
}

function judge(r: MockReading, at: Date, season: Season, time: DayTime, occasions: Occasion[]): { rank: number; reason: FitReason } | null {
  const reasons: [number, FitReason][] = [];
  const taken = r.taken ? new Date(r.taken) : null;
  if (taken && taken.getFullYear() < at.getFullYear() && taken.getMonth() === at.getMonth() && taken.getDate() === at.getDate()) {
    reasons.push([8, { kind: "years_ago", value: "", years: at.getFullYear() - taken.getFullYear() }]);
  }
  const calendar = (r.occasions ?? []).filter((o) => o !== "birthday" && o !== "wedding");
  const now = calendar.find((o) => occasions.includes(o));
  if (calendar.length > 0 && !now) return null;
  if (now) reasons.push([6, { kind: "occasion", value: now, years: null }]);
  if (r.seasons?.length) {
    if (!r.seasons.includes(season)) return null;
    reasons.push([3, { kind: "season", value: season, years: null }]);
  }
  const off = r.times?.length && !r.times.includes(time) ? -2 : 0;
  if (r.times?.includes(time)) reasons.push([2, { kind: "time", value: time, years: null }]);
  return { rank: off + reasons.reduce((sum, [n]) => sum + n, 0), reason: reasons[0]?.[1] ?? { kind: "any", value: "", years: null } };
}

export function mockInsights(host: Host) {
  const { bootstrap, fitting } = host.data;
  let state: InsightsState = structuredClone(bootstrap.insights ?? NO_INSIGHTS);
  // like the backend: readers never learn which entities there are
  const answer = (): InsightsState => structuredClone(bootstrap.is_admin ? state : { ...state, entity_id: null, candidates: [] });
  const adminOnly = (): void => {
    if (!bootstrap.is_admin) throw new ApiError("Unauthorized", "unauthorized");
  };
  const put = (next: InsightsState): InsightsState => {
    state = next;
    host.push(answer());
    return answer();
  };
  const handlers = {
    "artframe_studio/insights/get": answer,
    "artframe_studio/insights/configure": ({ entity_id }: CommandMap["artframe_studio/insights/configure"]["req"]) => {
      adminOnly();
      if (entity_id === null) return put({ ...state, entity_id: null, entity_name: null, state: "off", resumes_at: null });
      const found = state.candidates.find((c) => c.entity_id === entity_id);
      if (!found) throw new ApiError("Unknown entity", "invalid_format");
      return put({ ...state, entity_id, entity_name: found.name, state: state.read < state.total ? "reading" : "done", resumes_at: null });
    },
    "artframe_studio/insights/set_days": ({ days }: CommandMap["artframe_studio/insights/set_days"]["req"]) => {
      adminOnly();
      return put({ ...state, days: structuredClone(days) });
    },
    "artframe_studio/rotation/preview_fitting": ({ rotation, device_id, at }: CommandMap["artframe_studio/rotation/preview_fitting"]["req"]) => {
      adminOnly();
      if (fitting?.preview === "pending") return new Promise<never>(() => undefined);
      if (fitting?.preview === "fails") throw new ApiError("Zeitüberschreitung beim Verbinden mit der Integration", "timeout");
      if ((rotation.source ?? "albums") === "albums" && !rotation.album_ids?.length) throw new ApiError("source_needs_album", "service_validation_error", {}, { key: "source_needs_album" });
      const when = at ? new Date(at) : new Date(host.now());
      const month = when.getMonth() + 1;
      const moment = {
        season: seasonOf(month),
        time: timeOf(when.getHours()),
        occasions: occasionsOf(month, when.getDate()),
        own_days: state.days.filter((d) => d.month === month && d.day === when.getDate()),
      };
      const albums = new Set(rotation.album_ids);
      const pool = host.images().filter((i) => !i.trashed_at && (rotation.source === "library" || i.albums.some((a) => albums.has(a))));
      const readings = fitting?.readings ?? {};
      const dayOf = (i: ImageEntry): OwnDay | undefined => moment.own_days.find((d) => host.albums().some((a) => a.id === d.album_id && a.image_ids.includes(i.id)));
      let fits = pool.flatMap((i) => {
        const day = dayOf(i);
        if (day) return [{ image: i, rank: 100, reason: { kind: "own_day", value: day.name, years: day.year ? when.getFullYear() - day.year : null } as FitReason }];
        const verdict = judge(state.entity_id ? (readings[i.id] ?? {}) : { taken: readings[i.id]?.taken }, when, moment.season, moment.time, moment.occasions);
        return verdict ? [{ image: i, ...verdict }] : [];
      });
      if (fits.some((f) => f.rank === 100)) fits = fits.filter((f) => f.rank === 100);
      const matching = fits.length;
      if (fits.length < 2) fits = pool.map((image) => ({ image, rank: 0, reason: { kind: "any", value: "", years: null } as FitReason }));
      const tall = host.frames().find((f) => f.info.device_id === device_id)?.info.mounting ?? 0;
      const upright = fits.filter((f) => f.image.height > f.image.width === (tall % 180 === 0));
      const shown = (upright.length > 1 ? upright : fits).sort((a, b) => b.rank - a.rank).slice(0, 6);
      return {
        moment,
        total: pool.length,
        // like the backend: what really fits, also when all of them take their turn
        fitting: matching,
        read: pool.filter((i) => state.entity_id && readings[i.id]).length,
        picks: shown.map((f) => ({ image_id: f.image.id, reason: f.reason })),
      };
    },
  };
  return { handlers, state: answer };
}
