import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");

function loadSurface(nativeModule: object | null, surface: () => object) {
  let loaded: unknown;
  jest.isolateModules(() => {
    jest.doMock("expo", () => ({ requireOptionalNativeModule: () => nativeModule }));
    jest.doMock("@/components/pearl-character/surface", surface);
    loaded = require("@/components/pearl-character/load-surface").default;
  });
  return loaded;
}

test("Metro bundles three's ES module build for the shared renderer", () => {
  // Metro's config can't load inside Jest, so resolve in a plain Node process.
  const filePath = execFileSync(process.execPath, ["-e", `
    const { filePath } = require("./metro.config.js").resolver.resolveRequest(
      { originModulePath: ${JSON.stringify(path.resolve(root, "../lib/pearl-character/renderer.ts"))} },
      "three", "ios",
    );
    process.stdout.write("\\n" + filePath);
  `], { cwd: root, encoding: "utf8" }).split("\n").pop()!;
  expect(filePath).toBe(path.join(root, "node_modules/three/build/three.module.js"));
  // React Native's `process` has no `emitWarning`.
  expect(fs.readFileSync(filePath, "utf8")).not.toContain("process.emitWarning");
});

test("the 3D surface loads when expo-gl is linked", () => {
  expect(loadSurface({}, () => ({ default: "surface" }))).toEqual({ default: "surface" });
});

test("binaries without expo-gl skip the 3D surface", () => {
  const surface = jest.fn(() => ({ default: "surface" }));
  expect(loadSurface(null, surface)).toBeNull();
  expect(surface).not.toHaveBeenCalled();
});

test("a surface module that throws on load falls back", () => {
  expect(loadSurface({}, () => { throw new TypeError("undefined is not a function"); })).toBeNull();
});
