import { render } from "@testing-library/react-native";
import { View } from "react-native";
import * as ios from "@/components/ui/icons.ios";
import * as fallback from "@/components/ui/icons.ts";
import { Icon } from "@/components/ui/icon";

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

test("the iOS catalog renders every public icon, including aliases", async () => {
  expect(Object.keys(ios).sort()).toEqual(Object.keys(fallback).sort());
  expect(ios.CheckIcon).not.toBe(fallback.CheckIcon);
  const { getAllByTestId } = await render(
    <View>
      {Object.entries(ios).map(([name, Glyph]) => (
        <Glyph key={name} testID="glyph" size={20} color="#336699" />
      ))}
    </View>,
  );
  expect(getAllByTestId("glyph")).toHaveLength(Object.keys(fallback).length);
});

test("direct and wrapped icons honor classes and explicit overrides", async () => {
  const { getByTestId } = await render(
    <View>
      <ios.CheckIcon testID="direct" className="size-3.5 text-primary" />
      <Icon testID="wrapped" as={ios.CheckIcon} className="size-3.5 text-primary" />
      <ios.BellIcon testID="overrides" className="size-3.5 text-primary" size={18} color="#123456" />
    </View>,
  );
  for (const id of ["direct", "wrapped"]) {
    expect(getByTestId(id).props).toMatchObject({ width: 14, height: 14, color: "#336699" });
  }
  expect(getByTestId("overrides").props).toMatchObject({ width: 18, height: 18, color: "#123456" });
});
