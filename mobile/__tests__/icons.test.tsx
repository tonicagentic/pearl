import { render } from "@testing-library/react-native";
import { View } from "react-native";
import { getToolPresentation } from "@/components/assistant-ui/elements/tool-presentation";
import * as icons from "@/components/ui/icons";
import * as iosArtwork from "@/components/ui/icon-artwork.ios";
import * as artwork from "@/components/ui/icon-artwork.ts";
import { Icon } from "@/components/ui/icon";
import { Jobs, Stop } from "@/lib/pearl-icons/paths";

// Metro generates the class stylesheet in the app. Supply two known values
// here and use the adapter's actual mapping to exercise both render paths.
jest.mock("uniwind", () => ({
  withUniwind: (
    Component: React.ComponentType,
    mapping: Record<string, { fromClassName: string; styleProperty?: string }>,
  ) => {
    function Styled(props: Record<string, unknown>) {
      const values: Record<string, unknown> = { ...props };
      const styles: Record<string, unknown> = { width: 14, color: "#336699" };
      for (const [name, option] of Object.entries(mapping)) {
        if (props[option.fromClassName] && option.styleProperty) {
          values[name] ??= styles[option.styleProperty];
        }
      }
      return <Component {...values} />;
    }
    return Styled;
  },
}));

test("the shared catalog renders every public icon, including aliases", async () => {
  expect(icons.NewChatIcon).toBe(icons.SquarePenIcon);
  expect(icons.NewChatIcon).not.toBe(icons.AddIcon);
  expect(icons.AgentsIcon).not.toBe(icons.MemoryIcon);
  expect(Object.keys(iosArtwork).sort()).toEqual(Object.keys(artwork).sort());
  expect(icons.CameraIcon).not.toBe(iosArtwork.CameraIcon);
  expect(icons.CameraIcon).not.toBe(artwork.CameraIcon);
  const { getAllByTestId } = await render(
    <View>
      {Object.entries(icons).map(([name, Glyph]) => (
        <Glyph key={name} testID="glyph" size={20} color="#336699" />
      ))}
    </View>,
  );
  expect(getAllByTestId("glyph")).toHaveLength(Object.keys(icons).length);
});

test("desktop actions use the laptop without changing browser actions", () => {
  expect(getToolPresentation("desktop").icon).toBe(icons.ComputerIcon);
  expect(getToolPresentation("browser").icon).toBe(icons.GlobeIcon);
});

test("native SVG selects the correct paths and separates solid details", async () => {
  const { getByTestId, toJSON, rerender } = await render(
    <Icon testID="jobs" as={icons.JobsIcon} className="size-3.5 text-primary" />,
  );
  expect(getByTestId("jobs").props).toMatchObject({
    vbWidth: 16, vbHeight: 16, strokeWidth: Jobs[16].weight,
  });
  expect(JSON.stringify(toJSON())).toContain(Jobs[16].stroke);
  expect(JSON.stringify(toJSON())).toContain(Jobs[16].fill);
  await rerender(<icons.StopIcon testID="stop" size={22} />);
  expect(getByTestId("stop").props).toMatchObject({ vbWidth: 24, vbHeight: 24 });
  expect(JSON.stringify(toJSON())).toContain(Stop[24].fill);
});

test("direct and wrapped icons honor classes and explicit overrides", async () => {
  const { getByTestId } = await render(
    <View>
      <icons.CheckIcon testID="direct" className="size-3.5 text-primary" />
      <Icon testID="wrapped" as={icons.CheckIcon} className="size-3.5 text-primary" />
      <icons.BellIcon testID="overrides" className="size-3.5 text-primary" size={18} color="#123456" />
    </View>,
  );
  for (const id of ["direct", "wrapped"]) {
    expect(getByTestId(id).props).toMatchObject({ width: 14, height: 14, color: "#336699" });
  }
  expect(getByTestId("overrides").props).toMatchObject({ width: 18, height: 18, color: "#123456" });
});
