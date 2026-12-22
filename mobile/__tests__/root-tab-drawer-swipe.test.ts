import { isRootTabOverviewPath } from "@/src/root-tab-drawer-swipe";

describe("isRootTabOverviewPath", () => {
  it("matches the four tab roots only", () => {
    expect(isRootTabOverviewPath("/")).toBe(true);
    expect(isRootTabOverviewPath("/projects")).toBe(true);
    expect(isRootTabOverviewPath("/feed")).toBe(true);
    expect(isRootTabOverviewPath("/workspace")).toBe(true);
  });

  it("rejects pushed stacks and other routes", () => {
    expect(isRootTabOverviewPath("/projects/p-1")).toBe(false);
    expect(isRootTabOverviewPath("/library")).toBe(false);
    expect(isRootTabOverviewPath("/chat")).toBe(false);
    expect(isRootTabOverviewPath("/settings")).toBe(false);
  });
});