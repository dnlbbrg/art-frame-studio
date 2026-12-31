/** The mock's `rotation/*` commands: save, delete, switch, "Change now" and the previews of a draft; split from mock.ts. */
import type { Album, CommandMap, DeliveryEntry, FrameEntry, ImageEntry, LiveEvent, Place, Rotation, RotationFrameResult, SleepState } from "../api/contract";
import { targetFrameIds } from "../views/schedules/logic";
import { canCancel } from "./delivery";
import { BATTERY } from "./fixtures/battery";
import type { FixtureName, MockData } from "./fixtures";
import { checkedAlbums, previewRules, storedRotation, withSaved } from "./mock-rules-serve";
import { previewUsage } from "./mock-usage";
import { ApiError } from "./transport";

interface Ports {
  data: MockData;
  now: () => number;
  fixture: FixtureName | undefined;
  rotations: () => Rotation[];
  setRotations: (rotations: Rotation[]) => void;
  wire: (rotation: Rotation) => Rotation;
  /** Like the backend: changed rotations push sleep and every frame. */
  refigure: () => void;
  newId: () => string;
  places: () => Place[];
  sleep: () => SleepState;
  albums: () => Album[];
  images: () => ImageEntry[];
  frames: () => FrameEntry[];
  setFrames: (frames: FrameEntry[]) => void;
  deliveries: () => DeliveryEntry[];
  emit: (e: LiveEvent) => void;
  send: (request: CommandMap["artframe_studio/send"]["req"]) => unknown;
}

const refuse = (key: string): ApiError => new ApiError(key, "service_validation_error", {}, { key });

/** Like the backend: each frame of the slideshow gets a picture it does not show, no two the same; a pause after a hand send and a temporary show end. */
async function changeNow(p: Ports, id: string): Promise<{ frames: RotationFrameResult[] }> {
  const rotation = p.rotations().find((r) => r.id === id);
  if (!rotation) throw refuse("rotation_not_found");
  if (!rotation.enabled || rotation.mode === "static") throw refuse("slideshow_not_running");
  const inAlbums = new Set(p.albums().flatMap((a) => (rotation.album_ids.includes(a.id) ? a.image_ids : [])));
  const pool = p.images().filter((i) => !i.trashed_at && (rotation.source === "library" || inAlbums.has(i.id)));
  const taken = new Set<string>();
  const results: RotationFrameResult[] = [];
  for (const deviceId of targetFrameIds(rotation, p.places(), p.rotations())) {
    const frame = p.frames().find((f) => f.info.device_id === deviceId);
    if (!frame) continue;
    let reason: RotationFrameResult["reason"] = null;
    if (rotation.source === "frame") {
      // the frame steps through its own pictures: nothing goes out from here
      if (p.deliveries().some((d) => d.device_id === deviceId && canCancel(d))) reason = "busy";
    } else {
      const image = pool.find((i) => i.id !== frame.current_image_id && !taken.has(i.id));
      if (image) {
        taken.add(image.id);
        await p.send({ image_ids: [image.id], targets: [deviceId], fit: "cover" });
      } else reason = "no_picture";
    }
    if (!reason) {
      const next: FrameEntry = { ...frame, schedule_paused: null, temporary: null };
      p.setFrames(p.frames().map((f) => (f.info.device_id === deviceId ? next : f)));
      p.emit({ type: "frame", entry: structuredClone(next) });
    }
    results.push({ device_id: deviceId, sent: !reason, reason });
  }
  return { frames: results };
}

export function mockRotations(p: Ports) {
  const { data, now } = p;
  return {
    "artframe_studio/rotation/upsert": ({ rotation, restore = false }: CommandMap["artframe_studio/rotation/upsert"]["req"]) => {
      const stored = p.rotations().find((r) => r.id === rotation.id);
      const saved = p.wire(checkedAlbums(storedRotation(rotation, rotation.id ?? p.newId(), stored), p.albums(), restore));
      p.setRotations(withSaved(p.rotations(), saved));
      p.refigure();
      return saved;
    },
    "artframe_studio/rotation/delete": ({ rotation_id }: CommandMap["artframe_studio/rotation/delete"]["req"]) => {
      p.setRotations(p.rotations().filter((r) => r.id !== rotation_id));
      p.refigure();
      return {};
    },
    "artframe_studio/rotation/enable": ({ rotation_id, enabled }: CommandMap["artframe_studio/rotation/enable"]["req"]) => {
      const current = p.rotations().find((r) => r.id === rotation_id);
      if (!current) throw new ApiError("Unknown rotation", "not_found");
      const next = p.wire({ ...current, enabled });
      p.setRotations(p.rotations().map((r) => (r.id === rotation_id ? next : r)));
      p.refigure();
      return next;
    },
    "artframe_studio/rotation/change_now": ({ rotation_id }: CommandMap["artframe_studio/rotation/change_now"]["req"]) => changeNow(p, rotation_id),
    "artframe_studio/rotation/preview_usage": ({ rotation }: CommandMap["artframe_studio/rotation/preview_usage"]["req"]) => {
      // a fixture can hold the answer back to show the loading state
      if (data.previewPending) return new Promise<never>(() => undefined);
      const battery = Object.fromEntries(
        data.bootstrap.frames.map((f) => [f.info.device_id, BATTERY.editorRows(p.fixture === "battery" ? now() : null, f.info.device_id)] as const).filter(([, rows]) => rows.length > 0),
      );
      return previewUsage(rotation, {
        usage: data.bootstrap.usage,
        rotations: p.rotations(),
        places: p.places(),
        sleep: p.sleep(),
        frames: p.frames(),
        battery,
        nowMs: now(),
        timeZone: data.bootstrap.time_zone,
      });
    },
    "artframe_studio/rotation/preview_rules": ({ rules, month, count = 5, outside = "hold" }: CommandMap["artframe_studio/rotation/preview_rules"]["req"]) =>
      previewRules(rules, month, count, now(), data.bootstrap.time_zone, outside),
  };
}
