import {
  tabGroupForPathname,
  tabOwnedHref,
} from "@/src/tab-owned-href";

describe("tabOwnedHref", () => {
  it.each([
    ["/", "(home)", "/(drawer)/(tabs)/(home)"],
    ["/chat/thread", "(home)", "/(drawer)/(tabs)/(home)/chat/thread"],
    ["/projects", "(projects)", "/(drawer)/(tabs)/(projects)/projects"],
    ["/projects/p-1/files/f-2", "(projects)", "/(drawer)/(tabs)/(projects)/projects/p-1/files/f-2"],
    ["/feed", "(feed)", "/(drawer)/(tabs)/(feed)/feed"],
    ["/workspace", "(workspace)", "/(drawer)/(tabs)/(workspace)/workspace"],
    ["/goals/g-1", "(workspace)", "/(drawer)/(tabs)/(workspace)/goals/g-1"],
    ["/tasks/t-1", "(workspace)", "/(drawer)/(tabs)/(workspace)/tasks/t-1"],
    ["/wiki/page-1", "(workspace)", "/(drawer)/(tabs)/(workspace)/wiki/page-1"],
    ["/library", "(workspace)", "/(drawer)/(tabs)/(workspace)/library"],
    ["/businesses/b-1", "(workspace)", "/(drawer)/(tabs)/(workspace)/businesses/b-1"],
    ["/routines/r-1", "(workspace)", "/(drawer)/(tabs)/(workspace)/routines/r-1"],
    ["/responsibilities/r-1", "(workspace)", "/(drawer)/(tabs)/(workspace)/responsibilities/r-1"],
    ["/finances/transactions", "(workspace)", "/(drawer)/(tabs)/(workspace)/finances/transactions"],
    ["/automations/edit", "(workspace)", "/(drawer)/(tabs)/(workspace)/automations/edit"],
    ["/agents/researcher", "(workspace)", "/(drawer)/(tabs)/(workspace)/agents/researcher"],
    ["/agent-directory/researcher", "(workspace)", "/(drawer)/(tabs)/(workspace)/agent-directory/researcher"],
    ["/notes/n-1", "(workspace)", "/(drawer)/(tabs)/(workspace)/notes/n-1"],
    ["/history", "(workspace)", "/(drawer)/(tabs)/(workspace)/history"],
  ])("maps %s to %s", (path, group, expected) => {
    expect(tabGroupForPathname(path)).toBe(group);
    expect(tabOwnedHref(path)).toBe(expected);
  });

  it("preserves path params, query, and hash", () => {
    expect(tabOwnedHref("/wiki/family%20rules?mode=edit&from=search#sharing")).toBe(
      "/(drawer)/(tabs)/(workspace)/wiki/family%20rules?mode=edit&from=search#sharing",
    );

    const href = {
      pathname: "/projects/[id]",
      params: { id: "p-1", from: "activity" },
    } as const;
    expect(tabOwnedHref(href)).toEqual({
      pathname: "/(drawer)/(tabs)/(projects)/projects/[id]",
      params: { id: "p-1", from: "activity" },
    });
  });

  it.each([
    "/settings",
    "/settings/activity?filter=wiki",
    "/sign-in",
    "/verify-email#done",
    "/workbench/one",
    "/project-notes",
    "https://pearl.diy/wiki",
    "pearl:///wiki",
    "/(drawer)/(tabs)/(workspace)/wiki",
  ])("passes unknown or already-qualified hrefs through: %s", (href) => {
    expect(tabGroupForPathname(href)).toBeNull();
    expect(tabOwnedHref(href)).toBe(href);
  });
});
