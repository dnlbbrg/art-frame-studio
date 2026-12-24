// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { PLACE_NAME_MAX } from "../src/views/wall/model";
import { view } from "./helpers/onboarding-rig";

describe("first run: the wall name", () => {
  it("stops at the backend's limit, like the wall page", async () => {
    const el = await view("default", "walls");
    expect(el.shadowRoot?.querySelector("af-field")?.getAttribute("maxlength")).toBe(String(PLACE_NAME_MAX));
  });
});
