import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The "Quer" preview was not flush at the top with "Hoch".
describe("image details previews", () => {
  it("align the previews at the top edge", () => {
    const src = readFileSync(new URL("../src/views/library/lib-viewer-styles.ts", import.meta.url), "utf8");
    const block = src.slice(src.indexOf(".crops {"), src.indexOf("}", src.indexOf(".crops {")));
    expect(block).toMatch(/align-items:\s*flex-start/);
  });
});
