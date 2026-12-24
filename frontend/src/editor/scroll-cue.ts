/**
 * A list that scrolls on its own says so (phones draw no scrollbar): while content waits below, `more` stands on it
 * and a fade with a chevron lies over its lower edge. The cue takes no room, so the list measures the same.
 */
export function scrollCue(el: HTMLElement): void {
  const cue = document.createElement("div");
  cue.className = "more-cue";
  cue.setAttribute("aria-hidden", "true");
  cue.innerHTML = '<af-icon name="chevron-down" size="16"></af-icon>';
  el.append(cue);
  const sync = (): void => void el.classList.toggle("more", el.scrollHeight - el.clientHeight - el.scrollTop > 1);
  el.addEventListener("scroll", sync, { passive: true });
  new ResizeObserver(sync).observe(el);
  sync();
}
