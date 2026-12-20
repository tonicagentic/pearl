import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as icons from "@/components/ui/icons";
import * as paths from "@/lib/pearl-icons/paths";

test("all Pearl components render both Figma masters on the server", () => {
  const components = new Map(
    Object.values(icons).map((icon) => [icon.displayName, icon]),
  );
  assert.equal(Object.keys(paths).length, 166);
  for (const glyph of Object.values(paths)) {
    const Icon = components.get(`Pearl / ${glyph.name}`);
    assert.ok(Icon, glyph.name);
    for (const size of [16, 24] as const) {
      const master = glyph[size];
      const svg = renderToStaticMarkup(createElement(Icon, { size }));
      assert.ok(svg.includes(`viewBox="0 0 ${size} ${size}"`));
      assert.ok(master.stroke || master.fill);
      if (master.stroke) {
        assert.ok(svg.includes(`d="${master.stroke}"`));
        assert.ok(svg.includes(`stroke-width="${master.weight}"`));
      }
      if (master.fill) {
        assert.ok(svg.includes(`d="${master.fill}" fill="currentColor" stroke="none"`));
      }
    }
  }
});

test("Tailwind sizing, stroke overrides and accessible names work without a DOM", () => {
  for (const className of ["size-3.5", "text-foreground size-[18px]", "w-4 h-4"]) {
    const small = renderToStaticMarkup(createElement(icons.CheckIcon, { className }));
    assert.match(small, /viewBox="0 0 16 16"/);
    assert.match(small, /aria-hidden="true"/);
  }
  const labelled = renderToStaticMarkup(createElement(icons.CheckIcon, {
    className: "size-5",
    "aria-label": "Done",
    absoluteStrokeWidth: true,
    strokeWidth: 2,
  }));
  assert.match(labelled, /viewBox="0 0 24 24"/);
  assert.match(labelled, /stroke-width="2.4"/);
  assert.match(labelled, /aria-label="Done"/);
  assert.doesNotMatch(labelled, /aria-hidden/);
});

test("compatibility names preserve distinct product concepts", () => {
  assert.equal(icons.InboxIcon, icons.TasksIcon);
  assert.equal(icons.BotIcon, icons.AgentsIcon);
  assert.equal(icons.BrainIcon, icons.MemoryIcon);
  assert.notEqual(icons.AgentsIcon, icons.MemoryIcon);
  assert.notEqual(icons.NewChatIcon, icons.PlusIcon);
  assert.notEqual(icons.LibraryIcon, icons.FileTextIcon);
  assert.notEqual(icons.ComputerIcon, icons.MonitorIcon);
});
