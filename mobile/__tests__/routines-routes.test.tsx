import LegacyResponsibilitiesRoute from "@/app/(drawer)/(tabs)/(workspace)/responsibilities";
import LegacyResponsibilityDetailRoute from "@/app/(drawer)/(tabs)/(workspace)/responsibilities/[id]";
import LegacyMoreResponsibilitiesRoute from "@/app/(drawer)/(tabs)/(workspace)/more/responsibilities";
import LegacyMoreResponsibilityDetailRoute from "@/app/(drawer)/(tabs)/(workspace)/more/responsibilities/[id]";
import { routineDetailHref, routineListHref } from "@/src/routines-hrefs";

jest.mock("expo-router", () => ({
  Redirect: () => null,
  useLocalSearchParams: () => ({ id: "area-1", source: "legacy" }),
}));

test("canonical routines hrefs use the workspace-owned route", () => {
  expect(routineListHref("drawer")).toBe("/routines");
  expect(routineDetailHref("more", "area 1")).toBe("/routines/area%201");
});

test.each([
  [LegacyResponsibilitiesRoute, "/routines"],
  [LegacyMoreResponsibilitiesRoute, "/routines"],
  [LegacyResponsibilityDetailRoute, "/routines/[id]"],
  [LegacyMoreResponsibilityDetailRoute, "/routines/[id]"],
])("legacy route redirects to %s", (Route, pathname) => {
  const element = Route();
  expect(element.props.href).toEqual({
    pathname,
    params: { id: "area-1", source: "legacy" },
  });
});
