import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildFixture, FIXTURE_NAMES, mergeFixtureModules, type Fixture } from "../src/data/fixtures";

const NOW = Date.UTC(2026, 11, 10, 12);
const fx: Fixture = (_now, base) => base();

describe("fixture modules", () => {
  it("merges the named function exports of every module", () => {
    const merged = mergeFixtureModules({ "./fixtures/a.ts": { one: fx, notAFixture: 3 }, "./fixtures/b.ts": { two: fx } }, ["default"]);
    expect(Object.keys(merged).sort()).toEqual(["one", "two"]);
  });

  it("throws on a name two modules define", () => {
    expect(() => mergeFixtureModules({ "./fixtures/a.ts": { same: fx }, "./fixtures/b.ts": { same: fx } }, [])).toThrow(
      /duplicate fixture "same" in \.\/fixtures\/b\.ts \(already in \.\/fixtures\/a\.ts\)/,
    );
  });

  it("throws on a module name that the core table owns", () => {
    expect(() => mergeFixtureModules({ "./fixtures/a.ts": { default: fx } }, ["default"])).toThrow(/duplicate fixture "default"/);
  });

  it("loads the shipped modules next to the core table with unchanged names", () => {
    expect(FIXTURE_NAMES).toEqual(expect.arrayContaining(["default", "framepics", "appauth", "appNeedsLogin"]));
    expect(new Set(FIXTURE_NAMES).size).toBe(FIXTURE_NAMES.length);
    const login = buildFixture("appNeedsLogin", NOW).bootstrap;
    expect([login.app_auth_failed, login.app_connection]).toEqual([true, "needs_login"]);
    expect(buildFixture("appauth", NOW).bootstrap.app_connection).toBe("needs_login");
    expect(buildFixture("default", NOW).bootstrap.app_connection).toBe("none");
  });

  it("throws on an unknown fixture name instead of building a default-like one", () => {
    expect(() => buildFixture("defualt", NOW)).toThrow(/unknown fixture "defualt"/);
  });

  it("builds every fixture exactly as the pre-split fixtures.ts did (SHA-256 of the canonical JSON, from 5632597)", () => {
    const old = JSON.parse(readFileSync(new URL("./fixtures/fixtures-5632597.hashes.json", import.meta.url), "utf8")) as Record<string, string>;
    // every fixture of the split is still there, unchanged; modules added later are not pinned here.
    // Rehashed once on purpose (8f0e2327): usage.by_device leaves the device-list calls without a frame.
    // Rehashed a second time on purpose: the reported frame record no longer carries the vendor's signed url (21 of 22 fixtures;
    // the hashes of both states agree once url is ignored, so nothing else moved).
    // Rehashed a third time on purpose: rotations carry `rules`, `outside` and `conditions` instead of `windows` (every window is the
    // weekly rule of the migration; with the windows put back from the rules the old hashes come out again, so nothing else moved).
    expect(FIXTURE_NAMES).toEqual(expect.arrayContaining(Object.keys(old)));
    // offline_since joined the status after the split (0.1.2), next_change.rotation_id after 0.4.1; the hashes keep
    // proving the split changed nothing else
    const later = new Set(["offline_since", "rotation_id"]);
    const canonical = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(canonical)
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.keys(v)
                .filter((k) => !later.has(k))
                .sort()
                .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
            )
          : v;
    for (const [name, expected] of Object.entries(old)) {
      const actual = createHash("sha256")
        .update(JSON.stringify(canonical(JSON.parse(JSON.stringify(buildFixture(name, NOW))))))
        .digest("hex");
      expect(actual, name).toBe(expected);
    }
  });

  it("only references fixture names that exist", () => {
    const root = new URL("../", import.meta.url);
    const labDir = new URL("lab/", root);
    const files = [
      new URL("src/app-shell.ts", root),
      new URL("src/data/mock.ts", root),
      ...readdirSync(labDir)
        .filter((f) => f.endsWith(".mjs"))
        .map((f) => new URL(f, labDir)),
    ];
    // shapes: `fixture: "x"`, `fixture=x` in a URL, `buildFixture("x"`
    const shapes = [/\bfixture:\s*"(\w+)"/g, /\bfixture=(\w+)/g, /\bbuildFixture\(\s*"(\w+)"/g];
    const used = new Set<string>();
    for (const file of files) for (const re of shapes) for (const m of readFileSync(file, "utf8").matchAll(re)) used.add(m[1] as string);
    expect(used.size).toBeGreaterThan(5);
    expect([...used].filter((n) => !FIXTURE_NAMES.includes(n))).toEqual([]);
  });
});
