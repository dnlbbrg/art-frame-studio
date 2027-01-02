import type { ImageEntry } from "../../api/contract";
import type { Store } from "../../data/store";
import { runKept } from "./kept";

/** Save through a link the browser follows; `name` makes it a download instead of a navigation. */
function follow(href: string, name?: string): void {
  const a = document.createElement("a");
  a.href = href;
  if (name) a.download = name;
  a.rel = "noopener";
  a.click();
}

export function downloadImage(image: ImageEntry): void {
  follow(image.image_url, `${image.title || "image"}.webp`);
}

/** The album ZIP is an admin download; the server sends its signed links with the system info to admins only. */
export function downloadAlbum(store: Store, albumId: string): void {
  const system = store.state.system;
  if (!system?.zip_url) return;
  follow(system.zip_urls?.[albumId] ?? `${system.zip_url}/${encodeURIComponent(albumId)}.zip`);
}

/** The menu items of a picture that need nothing from the page: download, keep on a frame and allow deletion. */
export function runPictureItem(store: Store, item: string, image: ImageEntry): void {
  if (item === "download") downloadImage(image);
  else void runKept(store, item, image);
}
