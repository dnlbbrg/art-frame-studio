// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { LibGrid } from "../src/views/library/lib-grid";

const css = [LibGrid.styles]
  .flat(Infinity)
  .map((s) => (s as { cssText?: string }).cssText ?? "")
  .join(" ")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s+/g, " ");

describe("library tile chips on a narrow tile", () => {
  it("wraps a frame name into a second line instead of cutting it with an ellipsis", () => {
    const chip = /\.chip\.frame \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(chip).toMatch(/white-space: normal/);
    expect(chip).toMatch(/min-height: var\(--af-chip-height\)/);
    expect(/\.chip\.frame \.name \{([^}]*)\}/.exec(css)?.[1]).not.toMatch(/text-overflow/);
  });

  it("keeps a long frame name to two lines and lets the crop sentence wrap", () => {
    expect(/\.chip\.frame \.name \{([^}]*)\}/.exec(css)?.[1]).toMatch(/line-clamp: 2/);
    expect(/\.chip\.cropped \{([^}]*)\}/.exec(css)?.[1]).toMatch(/white-space: normal/);
  });

  it("gives up lines of a failure's reason on a low tile", () => {
    expect(css).toMatch(/:host\(\[narrow\]\) \.fail \.msg \{[^}]*line-clamp: var\(--lines, 4\)/);
  });

  it("keeps the send action in the menu where send, editor and menu do not fit side by side", () => {
    expect(css).toMatch(/\.cell\.tight \.actions > \[class\*="send"\] \{ display: none/);
  });

  it("drops the lock under the chips when both do not fit side by side", () => {
    expect(/\.foot \{([^}]*)\}/.exec(css)?.[1]).toMatch(/flex-wrap: wrap/);
  });
});
