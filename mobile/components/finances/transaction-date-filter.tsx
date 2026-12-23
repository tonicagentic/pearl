import { createElement, useState } from "react";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { Modal, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { reportMonth, validBillDate } from "@/lib/finance/report-policy";

export type TransactionDateBounds = { from?: string; to?: string; year?: string; month?: string };

function dayKey(date: Date) {
  return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dayDate(key: string) {
  return new Date(`${key}T12:00:00`);
}

function shiftDay(key: string, days: number) {
  const date = dayDate(key);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}

function monthBounds(year: number, month: number) {
  const period = reportMonth(year, month);
  return { from: period.start.toISOString().slice(0, 10), to: period.end.toISOString().slice(0, 10) };
}

function dateBounds(value: TransactionDateBounds) {
  if (value.from || value.to) return { from: value.from, to: value.to };
  const year = Number(value.year);
  const month = Number(value.month);
  return Number.isInteger(year) && year >= 1900 && year < 9999 &&
    Number.isInteger(month) && month >= 1 && month <= 12
    ? monthBounds(year, month) : {};
}

function dateLabel(key: string) {
  return dayDate(key).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function transactionDateLabel(value: TransactionDateBounds) {
  const { from, to } = dateBounds(value);
  if (!validBillDate(from ?? "") || !validBillDate(to ?? "") || (from && to && from >= to)) return "Invalid dates";
  if (!from) return to ? `Through ${dateLabel(shiftDay(to, -1))}` : undefined;
  if (!to) return `From ${dateLabel(from)}`;
  const last = shiftDay(to, -1);
  return from === last ? dateLabel(from) : `${dateLabel(from)} – ${dateLabel(last)}`;
}

export function TransactionDateFilter({ value, onChange, onClose }: {
  value: TransactionDateBounds;
  onChange: (value: TransactionDateBounds) => void;
  onClose: () => void;
}) {
  const today = new Date();
  const currentMonth = monthBounds(today.getFullYear(), today.getMonth() + 1);
  const priorMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1, 12);
  const lastMonth = monthBounds(priorMonth.getFullYear(), priorMonth.getMonth() + 1);
  const todayKey = dayKey(today);
  const bounds = dateBounds(value);
  const [start, setStart] = useState(bounds.from && validBillDate(bounds.from) ? bounds.from : currentMonth.from);
  const [end, setEnd] = useState(bounds.to && validBillDate(bounds.to) ? shiftDay(bounds.to, -1) : todayKey);
  const [custom, setCustom] = useState(false);
  const [active, setActive] = useState<"start" | "end" | null>(null);

  const apply = (next: TransactionDateBounds) => {
    onChange({ from: next.from, to: next.to, year: undefined, month: undefined });
    onClose();
  };
  const changeDay = (which: "start" | "end", day: string) => {
    if (which === "start") {
      setStart(day);
      if (day > end) setEnd(day);
    } else {
      setEnd(day);
      if (day < start) setStart(day);
    }
  };
  const options = [
    { label: "All dates", bounds: {} },
    { label: "This month", bounds: currentMonth },
    { label: "Last month", bounds: lastMonth },
    { label: "Last 30 days", bounds: { from: shiftDay(todayKey, -29), to: shiftDay(todayKey, 1) } },
  ];

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={["top", "bottom"]} className="flex-1 bg-background">
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
          <View className="flex-row items-center justify-between">
            <Text variant="title" accessibilityRole="header">Transaction dates</Text>
            <Button label="Cancel" size="sm" variant="quiet" onPress={onClose} />
          </View>
          <SettingsCard>
            {options.map(option => <SettingsRow key={option.label} label={option.label} showSeparator
              onPress={() => apply(option.bounds)} />)}
            <SettingsRow label="Custom range" onPress={() => setCustom(true)} />
          </SettingsCard>
          {custom && (
            <View className="gap-3">
              <Text variant="secondary">Choose the first and last day to include.</Text>
              {Platform.OS === "web" ? (
                <View className="gap-2">
                  {(["start", "end"] as const).map(which => <View key={which}>
                    <Text>{which === "start" ? "Start date" : "End date"}</Text>
                    {createElement("input", {
                      type: "date", "aria-label": which === "start" ? "Start date" : "End date",
                      value: which === "start" ? start : end,
                      onChange: event => { if (event.currentTarget.value) changeDay(which, event.currentTarget.value); },
                    })}
                  </View>)}
                </View>
              ) : (
                <>
                  <SettingsCard>
                    <SettingsRow label="Start date" detail={dateLabel(start)} showSeparator onPress={() => setActive("start")} />
                    <SettingsRow label="End date" detail={dateLabel(end)} onPress={() => setActive("end")} />
                  </SettingsCard>
                  {active && <DateTimePicker key={active} value={dayDate(active === "start" ? start : end)}
                    testID={`transaction-${active}-date`}
                    mode="date" display={Platform.OS === "ios" ? "inline" : "default"} presentation="dialog"
                    onDismiss={() => setActive(null)}
                    onValueChange={(_event, date) => {
                      changeDay(active, dayKey(date));
                      if (Platform.OS === "android") setActive(null);
                    }} />}
                </>
              )}
              <Button label="Apply date range" disabled={start > end}
                onPress={() => apply({ from: start, to: shiftDay(end, 1) })} />
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
