import { useState, type ReactNode } from "react";
import { Alert, Platform, Pressable, useColorScheme, View, type StyleProp, type ViewStyle } from "react-native";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";

import { Button, type ButtonProps } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  PlusIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { formatReportMoney, validBillDate } from "@/lib/finance/report-policy";
import { cn } from "@/lib/utils";
import { usePearlHairlineBorder } from "@/src/navigation-theme";

export const FINANCE_GUTTER = 20;

export const tabular = { fontVariant: ["tabular-nums" as const] };

export function money(amount: number | null | undefined, opts?: { signed?: boolean; currency?: string }) {
  return amount == null ? "—" : formatReportMoney(amount, opts);
}

/** Compact whole-dollar label for charts and tiles. */
export function moneyShort(amount: number) {
  if (!Number.isFinite(amount)) return "—";
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
}

/** Ledger dates are UTC calendar days. */
export function financeDate(value: string | null | undefined, opts?: { year?: boolean | "auto"; weekday?: boolean }) {
  if (!value) return "";
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (!Number.isFinite(date.getTime())) return value;
  const year = opts?.year ?? "auto";
  const showYear = year === "auto" ? date.getUTCFullYear() !== new Date().getFullYear() : year;
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(showYear ? { year: "numeric" } : {}),
    ...(opts?.weekday ? { weekday: "short" } : {}),
  });
}

/** `semi_annual` → `Semi annual`. */
export function humanize(value: string | null | undefined) {
  if (!value) return "";
  const text = value.replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function confirmAction(title: string, message: string | undefined, label: string, run: () => void) {
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: label, style: "destructive", onPress: run },
  ]);
}

/** Overlay fill that stays visible on cards in both color schemes. */
export function useFinanceFill() {
  return useColorScheme() === "dark" ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.06)";
}

export function FinanceButton({ variant, style, ...props }: ButtonProps) {
  const fill = useFinanceFill();
  return <Button {...props} variant={variant}
    style={variant === "secondary" ? [{ backgroundColor: fill, borderWidth: 0 }, style] : style} />;
}

export function FinanceCard({ children, className, style, flush = false }: {
  children: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** Rows supply their own padding. */
  flush?: boolean;
}) {
  return (
    <Card className={cn("rounded-[20px]", flush ? "" : "gap-3 p-4", className)} style={style}>
      {children}
    </Card>
  );
}

export function FinanceSection({ title, detail, action, children }: {
  title: string;
  detail?: string;
  action?: { label: string; onPress: () => void; disabled?: boolean; accessibilityLabel?: string };
  children: ReactNode;
}) {
  return (
    <View className="gap-2.5">
      <View className="min-h-7 flex-row items-center justify-between gap-3 px-1">
        <View className="min-w-0 flex-1">
          <Text variant="detail" weight="semibold" accessibilityRole="header">{title}</Text>
          {detail ? <Text variant="caption">{detail}</Text> : null}
        </View>
        {action ? (
          <Pressable accessibilityRole="button" accessibilityLabel={action.accessibilityLabel ?? action.label}
            disabled={action.disabled} hitSlop={10} onPress={action.onPress}
            className={cn("active:opacity-60", action.disabled && "opacity-40")}>
            <Text variant="secondary" weight="medium" tone="default">{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function FinanceDivider({ inset = 16 }: { inset?: number }) {
  const color = usePearlHairlineBorder();
  return <View style={{ height: 1, marginLeft: inset, backgroundColor: color }} />;
}

export function FinanceRow({ title, subtitle, value, valueDetail, valueTone, leading, trailing, onPress,
  divider = false, chevron, disabled, accessibilityLabel, accessibilityHint, selected }: {
  title: string;
  subtitle?: string | null;
  value?: string | null;
  valueDetail?: string | null;
  valueTone?: "default" | "muted" | "destructive";
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  divider?: boolean;
  chevron?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  selected?: boolean;
}) {
  const body = (
    <View className="min-h-[52px] flex-row items-center gap-3 px-4 py-3">
      {leading}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="detail" weight="medium" numberOfLines={1}>{title}</Text>
        {subtitle ? <Text variant="secondary" numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {value != null || valueDetail ? (
        <View className="max-w-[48%] items-end gap-0.5">
          {value != null ? (
            <Text variant="detail" weight="medium" tone={valueTone ?? "default"} style={tabular} numberOfLines={1}>{value}</Text>
          ) : null}
          {valueDetail ? <Text variant="caption" numberOfLines={1} style={tabular}>{valueDetail}</Text> : null}
        </View>
      ) : null}
      {trailing}
      {(chevron ?? !!onPress) ? <Icon as={ChevronRightIcon} size={16} className="text-muted-foreground" /> : null}
    </View>
  );
  return (
    <View>
      {divider ? <FinanceDivider /> : null}
      {onPress ? (
        <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
          accessibilityHint={accessibilityHint} accessibilityState={{ disabled: !!disabled, selected }}
          disabled={disabled} onPress={onPress}
          className={cn("active:bg-muted/60", disabled && "opacity-50")}>
          {body}
        </Pressable>
      ) : body}
    </View>
  );
}

export function FinanceIcon({ icon, tone = "muted" }: { icon: LucideIcon; tone?: "muted" | "warning" }) {
  const fill = useFinanceFill();
  return (
    <View className="size-9 items-center justify-center rounded-full" style={{ backgroundColor: fill }}>
      <Icon as={icon} size={17} className={tone === "warning" ? "text-warning" : "text-muted-foreground"} />
    </View>
  );
}

export function FinanceAddRow({ label, onPress, disabled, divider = false }: {
  label: string; onPress: () => void; disabled?: boolean; divider?: boolean;
}) {
  return (
    <View>
      {divider ? <FinanceDivider /> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
        disabled={disabled} onPress={onPress}
        className={cn("min-h-12 flex-row items-center gap-2.5 px-4 py-3 active:bg-muted/60", disabled && "opacity-40")}>
        <Icon as={PlusIcon} size={16} className="text-muted-foreground" />
        <Text variant="detail" tone="muted" weight="medium">{label}</Text>
      </Pressable>
    </View>
  );
}

export function AmountRow({ label, value, detail, strong, tone }: {
  label: string; value: string; detail?: string; strong?: boolean; tone?: "default" | "muted" | "destructive";
}) {
  return (
    <View className="flex-row items-start justify-between gap-3">
      <View className="min-w-0 flex-1">
        <Text variant="secondary" tone={strong ? "default" : "muted"} weight={strong ? "semibold" : "regular"}>{label}</Text>
        {detail ? <Text variant="caption">{detail}</Text> : null}
      </View>
      <Text variant="secondary" tone={tone ?? "default"} weight={strong ? "semibold" : "medium"} style={tabular}>{value}</Text>
    </View>
  );
}

export function FinanceHeadline({ label, value, detail, tone }: {
  label: string; value: string; detail?: string | null; tone?: "default" | "destructive";
}) {
  return (
    <View className="gap-1">
      <Text variant="secondary" weight="medium">{label}</Text>
      <Text variant="display" weight="semibold" tone={tone ?? "default"} style={tabular}
        numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
      {detail ? <Text variant="secondary">{detail}</Text> : null}
    </View>
  );
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const fill = useFinanceFill();
  return (
    <View className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: fill }}>
      <View className={cn("h-full rounded-full", color ? "" : value > 1 ? "bg-destructive" : "bg-foreground")}
        style={{ width: `${pct * 100}%`, ...(color ? { backgroundColor: color } : {}) }} />
    </View>
  );
}

export function PeriodStepper({ label, unit = "month", onPrevious, onNext, previousDisabled, nextDisabled }: {
  label: string; unit?: string; onPrevious: () => void; onNext: () => void;
  previousDisabled?: boolean; nextDisabled?: boolean;
}) {
  return (
    <View className="flex-row items-center justify-between">
      <IconButton icon={ChevronLeftIcon} label={`Previous ${unit}`} size="sm" shape="circle"
        disabled={previousDisabled} onPress={onPrevious} />
      <Text variant="detail" weight="semibold">{label}</Text>
      <IconButton icon={ChevronRightIcon} label={`Next ${unit}`} size="sm" shape="circle"
        disabled={nextDisabled} onPress={onNext} />
    </View>
  );
}

export function SegmentedControl<T extends string | number>({ options, value, onChange, compact = false }: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  compact?: boolean;
}) {
  const fill = useFinanceFill();
  const dark = useColorScheme() === "dark";
  return (
    <View accessibilityRole="tablist" style={{ backgroundColor: fill }}
      className={cn("flex-row rounded-full p-1", compact && "self-start")}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable key={String(option.value)} accessibilityRole="tab" accessibilityLabel={option.label}
            accessibilityState={{ selected }} onPress={() => onChange(option.value)}
            className={cn("items-center justify-center rounded-full px-3", compact ? "min-h-7" : "min-h-9 flex-1",
              selected && !dark && "bg-card")}
            style={selected && dark ? { backgroundColor: "rgba(255,255,255,0.16)" } : undefined}>
            <Text variant={compact ? "caption" : "secondary"} weight={selected ? "semibold" : "medium"}
              tone={selected ? "default" : "muted"} numberOfLines={1}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ChoiceChips<T extends string>({ options, value, onChange, disabled, label }: {
  label?: string;
  options: readonly { value: T; label: string }[];
  value: T | null | undefined;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable key={option.value} accessibilityRole="button" accessibilityLabel={label ? `${label}: ${option.label}` : option.label}
            accessibilityState={{ selected, disabled: !!disabled }} disabled={disabled}
            onPress={() => onChange(option.value)}
            className={cn("min-h-9 justify-center rounded-full border px-3.5",
              selected ? "border-foreground bg-foreground" : "border-border bg-card", disabled && "opacity-50")}>
            <Text variant="secondary" weight="medium" className={selected ? "text-background" : "text-foreground"}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Disclosure({ label, children, defaultOpen = false, open: controlled, onToggle }: {
  label: string; children: ReactNode; defaultOpen?: boolean; open?: boolean; onToggle?: (open: boolean) => void;
}) {
  const [local, setLocal] = useState(defaultOpen);
  const open = controlled ?? local;
  return (
    <View className="gap-3">
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }}
        hitSlop={8} className="min-h-8 flex-row items-center gap-1.5 self-start active:opacity-60"
        onPress={() => { setLocal(!open); onToggle?.(!open); }}>
        <Text variant="secondary" weight="medium" tone="default">{label}</Text>
        <Icon as={open ? ChevronUpIcon : ChevronDownIcon} size={14} className="text-muted-foreground" />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

/** Collapsible card for long forms. */
export function FinanceGroup({ title, detail, children, defaultOpen = false }: {
  title: string; detail?: string; children: ReactNode; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <FinanceCard flush>
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)} className="min-h-[52px] flex-row items-center gap-3 px-4 py-3 active:bg-muted/60">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="detail" weight="semibold">{title}</Text>
          {detail ? <Text variant="caption" numberOfLines={1}>{detail}</Text> : null}
        </View>
        <Icon as={open ? ChevronUpIcon : ChevronDownIcon} size={16} className="text-muted-foreground" />
      </Pressable>
      {open ? <View className="gap-4 px-4 pb-4 pt-1">{children}</View> : null}
    </FinanceCard>
  );
}

export function FinanceEmpty({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <View className="items-start gap-1.5 p-4">
      <Text variant="detail" weight="medium">{title}</Text>
      {detail ? <Text variant="secondary">{detail}</Text> : null}
      {children ? <View className="mt-2 flex-row flex-wrap gap-2">{children}</View> : null}
    </View>
  );
}

/** Form sheet. Children mount only while open. */
export function FinanceSheet({ open, onClose, title, children, fit = false }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; fit?: boolean;
}) {
  if (!open) return null;
  return (
    <PlatformSheet open onClose={onClose} title={title} snapPoints={["full"]} fitContent={fit}>
      <View className="gap-4 px-1 pb-6 pt-1">{children}</View>
    </PlatformSheet>
  );
}

function localDay(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** YYYY-MM-DD field backed by the native date picker. */
export function FinanceDateField({ label, value, onChange, disabled, optional = false }: {
  label: string; value: string; onChange: (value: string) => void; disabled?: boolean; optional?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (Platform.OS === "web") {
    return <TextField label={label} accessibilityLabel={label} size="compact" placeholder="YYYY-MM-DD"
      value={value} onChangeText={onChange} editable={!disabled} />;
  }
  const valid = !!value && validBillDate(value);
  return (
    <View className="gap-1.5">
      <Text variant="caption" weight="medium" className="px-0.5">{label}</Text>
      <View className="flex-row items-center gap-2">
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${valid ? financeDate(value, { year: true }) : "not set"}`}
          accessibilityState={{ expanded: open, disabled: !!disabled }} disabled={disabled}
          onPress={() => {
            if (!open && !valid && Platform.OS === "ios") onChange(localDay(new Date()));
            setOpen(!open);
          }}
          className={cn("min-h-11 flex-1 flex-row items-center gap-2 rounded-xl border border-border bg-muted px-3",
            disabled && "opacity-50")}>
          <Icon as={CalendarIcon} size={16} className="text-muted-foreground" />
          <Text variant="detail" tone={valid ? "default" : "muted"}>{valid ? financeDate(value, { year: true }) : "Choose a date"}</Text>
        </Pressable>
        {optional && valid ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${label.toLowerCase()}`} hitSlop={8}
            onPress={() => { onChange(""); setOpen(false); }}>
            <Text variant="secondary" weight="medium">Clear</Text>
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <DateTimePicker value={valid ? new Date(`${value}T12:00:00`) : new Date()} mode="date"
          display={Platform.OS === "ios" ? "inline" : "default"} presentation="dialog"
          onDismiss={() => setOpen(false)}
          onValueChange={(_event, date) => {
            onChange(localDay(date));
            if (Platform.OS === "android") setOpen(false);
          }} />
      ) : null}
    </View>
  );
}
