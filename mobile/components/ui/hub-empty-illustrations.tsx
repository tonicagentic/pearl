import Svg, {
  Circle,
  Line,
  Path,
  Rect,
} from "react-native-svg";
import { useCSSVariable } from "uniwind";

type Palette = {
  readonly ink: string;
  readonly muted: string;
  readonly card: string;
  readonly fill: string;
  readonly border: string;
};

function useIllustrationPalette(): Palette {
  const vars = useCSSVariable([
    "--color-foreground",
    "--color-muted-foreground",
    "--color-card",
    "--color-muted",
    "--color-border",
  ]);
  const asHex = (value: string | number | undefined, fallback: string) =>
    typeof value === "string" && value.length > 0 ? value : fallback;
  return {
    ink: asHex(vars[0], "#111111"),
    muted: asHex(vars[1], "#737373"),
    card: asHex(vars[2], "#FFFFFF"),
    fill: asHex(vars[3], "#F4F4F5"),
    border: asHex(vars[4], "#E4E4E7"),
  };
}

/** Durable background loop connected to task/artifact cards and check badge. */
export function JobsIllustration() {
  const p = useIllustrationPalette();
  return (
    <Svg width={152} height={108} viewBox="0 0 152 108" fill="none">
      {/* Soft backdrop */}
      <Circle cx={76} cy={54} r={42} fill={p.fill} />

      {/* Outer orbit */}
      <Circle
        cx={76}
        cy={54}
        r={34}
        stroke={p.border}
        strokeWidth={1.5}
        strokeDasharray="4 4"
      />

      {/* Center Jobs loop emblem */}
      <Circle
        cx={76}
        cy={54}
        r={20}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.5}
      />
      <Path
        d="M68 48 H84 V60 H68 Z"
        stroke={p.ink}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Path
        d="M73 45 L76 48 L73 51"
        stroke={p.ink}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M79 57 L76 60 L79 63"
        stroke={p.ink}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Left card: running file/work */}
      <Rect
        x={12}
        y={26}
        width={34}
        height={26}
        rx={8}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.5}
      />
      <Line
        x1={20}
        y1={35}
        x2={38}
        y2={35}
        stroke={p.ink}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Line
        x1={20}
        y1={42}
        x2={32}
        y2={42}
        stroke={p.muted}
        strokeOpacity={0.55}
        strokeWidth={1.6}
        strokeLinecap="round"
      />

      {/* Bottom-right badge: completed check */}
      <Circle
        cx={118}
        cy={72}
        r={14}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.5}
      />
      <Path
        d="M113 72 L116.5 75.5 L123.5 68.5"
        stroke={p.ink}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Top-right dot: scheduled pulse */}
      <Circle cx={116} cy={28} r={5} fill={p.ink} />
    </Svg>
  );
}

/** Nested personal handbook / wiki tree with connected subpages. */
export function WikiIllustration() {
  const p = useIllustrationPalette();
  return (
    <Svg width={152} height={108} viewBox="0 0 152 108" fill="none">
      {/* Soft backdrop */}
      <Rect x={24} y={14} width={104} height={80} rx={16} fill={p.fill} />

      {/* Root page card */}
      <Rect
        x={36}
        y={22}
        width={80}
        height={24}
        rx={8}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.5}
      />
      <Circle cx={48} cy={34} r={3.5} fill={p.ink} />
      <Line
        x1={57}
        y1={34}
        x2={102}
        y2={34}
        stroke={p.ink}
        strokeWidth={2}
        strokeLinecap="round"
      />

      {/* Tree connectors */}
      <Path
        d="M48 46 V78 M48 60 H58 M48 78 H58"
        stroke={p.muted}
        strokeOpacity={0.55}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Nested child page 1 */}
      <Rect
        x={58}
        y={52}
        width={58}
        height={16}
        rx={6}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.5}
      />
      <Line
        x1={66}
        y1={60}
        x2={104}
        y2={60}
        stroke={p.muted}
        strokeWidth={1.8}
        strokeLinecap="round"
      />

      {/* Nested child page 2 */}
      <Rect
        x={58}
        y={72}
        width={48}
        height={16}
        rx={6}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.5}
      />
      <Line
        x1={66}
        y1={80}
        x2={94}
        y2={80}
        stroke={p.muted}
        strokeOpacity={0.65}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** Bank account card flowing into categorized spending bars. */
export function FinancesIllustration() {
  const p = useIllustrationPalette();
  return (
    <Svg width={152} height={108} viewBox="0 0 152 108" fill="none">
      {/* Backdrop */}
      <Rect x={16} y={16} width={120} height={76} rx={16} fill={p.fill} />

      {/* Linked account card (left) */}
      <Rect
        x={24}
        y={30}
        width={48}
        height={34}
        rx={8}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.5}
      />
      <Rect x={31} y={38} width={10} height={7} rx={2} fill={p.ink} />
      <Line
        x1={31}
        y1={53}
        x2={62}
        y2={53}
        stroke={p.muted}
        strokeOpacity={0.55}
        strokeWidth={1.8}
        strokeLinecap="round"
      />

      {/* Flow curves into category bars */}
      <Path
        d="M72 41 C80 41, 80 34, 88 34 M72 47 H88 M72 53 C80 53, 80 60, 88 60"
        stroke={p.muted}
        strokeOpacity={0.55}
        strokeWidth={1.5}
        strokeLinecap="round"
      />

      {/* Categorized spend bars (right) */}
      <Rect
        x={88}
        y={26}
        width={40}
        height={44}
        rx={8}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.5}
      />
      <Rect x={95} y={33} width={26} height={5} rx={2.5} fill={p.ink} />
      <Rect
        x={95}
        y={45}
        width={20}
        height={5}
        rx={2.5}
        fill={p.muted}
        fillOpacity={0.65}
      />
      <Rect
        x={95}
        y={57}
        width={14}
        height={5}
        rx={2.5}
        fill={p.muted}
        fillOpacity={0.35}
      />

      {/* Summary pill below */}
      <Rect
        x={44}
        y={74}
        width={64}
        height={10}
        rx={5}
        fill={p.card}
        stroke={p.border}
        strokeWidth={1.2}
      />
      <Line
        x1={56}
        y1={79}
        x2={96}
        y2={79}
        stroke={p.muted}
        strokeOpacity={0.55}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </Svg>
  );
}
