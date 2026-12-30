import assert from "node:assert/strict";
import test from "node:test";
import { Box3, Mesh, Vector3 } from "three";
import { PEARL_SYMBOL } from "../lib/brand/pearl-paths.ts";
import {
  characterSchema, defaultCharacter, headwear, parseCharacter,
} from "../lib/pearl-character/config.ts";
import { createPearlScene } from "../lib/pearl-character/scene.ts";
import { pearlShape } from "../lib/pearl-character/shape.ts";

const angles = Array.from({ length: 96 }, (_, i) => Math.PI * i / 48);

test("the shell follows every anchor of the Pearl logo", () => {
  const [, , width, height] = PEARL_SYMBOL.viewBox.split(" ").map(Number);
  const anchors = PEARL_SYMBOL.d.match(/-?[\d.]+/g)!.map(Number);
  for (let i = 0; i < anchors.length; i += 6) {
    const x = anchors[i] * 2 / width - 1;
    const y = 1 - anchors[i + 1] * 2 / height;
    assert.ok(Math.abs(pearlShape.radius(Math.atan2(y, x)) - Math.hypot(x, y)) < 1e-6);
  }
});

test("accessory fittings invert the logo profile on the front hemisphere", () => {
  for (const angle of angles) {
    const r = pearlShape.radius(angle, 0.8);
    const z = pearlShape.front(Math.cos(angle) * r, Math.sin(angle) * r);
    assert.ok(Math.abs(z - 0.6) < 0.001);
    assert.ok(pearlShape.radius(angle, 0.99) < pearlShape.radius(angle));
  }
});

test("all accessory combinations fit the camera and dispose their meshes", () => {
  for (const hat of headwear) {
    for (const glasses of [false, true]) {
      const appearance = characterSchema.parse({ ...defaultCharacter, headwear: hat, glasses });
      const { body, eyes, camera, dispose } = createPearlScene(appearance);
      if (hat !== "none" && !glasses) assert.ok(body.children.length > 3, hat);
      const bounds = new Box3().setFromObject(body, true);
      assert.ok(bounds.min.x > camera.left && bounds.max.x < camera.right);
      assert.ok(bounds.min.y > camera.bottom && bounds.max.y < camera.top);
      assert.equal(eyes.length, 2);
      for (const eye of eyes) {
        assert.ok(eye.getWorldPosition(new Vector3()).z > 0.9);
      }
      // Allow for the playful tap bounce while turned in either direction.
      body.position.y = 0.145;
      for (const direction of [-1, 1]) {
        body.rotation.set(-0.08, direction * 0.48, direction * 0.09);
        const turned = new Box3().setFromObject(body, true);
        assert.ok(turned.max.y < camera.top, hat);
        assert.ok(turned.min.x > camera.left && turned.max.x < camera.right, hat);
      }
      const pending = new Set();
      body.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        for (const resource of [node.geometry, node.material]) {
          pending.add(resource);
          resource.addEventListener("dispose", () => pending.delete(resource));
        }
      });
      dispose();
      assert.equal(pending.size, 0);
    }
  }
});

test("legacy looks keep their color and accessories without altering the logo", () => {
  const parsed = parseCharacter({
    ...defaultCharacter, color: "sage", headwear: "cap", material: "glossy", charm: "star",
    roundness: 0, asymmetry: 100,
  });
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data, { ...defaultCharacter, color: "sage", headwear: "cap" });
});
