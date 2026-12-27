import { useRouter } from "expo-router";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import {
  BriefcaseIcon,
  Building2Icon,
  LandmarkIcon,
  ListTreeIcon,
  ReceiptIcon,
  StoreIcon,
} from "@/components/ui/icons";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { SettingsRow } from "@/components/ui/settings-row";
import { fetchFinanceAccounts } from "@/src/finances-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";

/** Unified Settings → Finances hub: Banking, Categorization, and Taxes. */
export function FinancesSettingsScreen() {
  const router = useRouter();
  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  const feedCount = accountsQuery.data?.feeds.length ?? 0;
  const banksDetail = accountsQuery.data
    ? feedCount === 0
      ? "Link bank"
      : feedCount === 1
        ? "1 connected"
        : `${feedCount} connected`
    : undefined;

  return (
    <SheetScaffold>
      <Section title="Banking">
        <SettingsRow
          icon={<Icon as={LandmarkIcon} className="size-5 text-foreground" />}
          label="Connected banks"
          detail={banksDetail}
          onPress={() => router.push("/settings/money/bank-feeds")}
        />
      </Section>

      <Section title="Categorization">
        <SettingsRow
          icon={<Icon as={ListTreeIcon} className="size-5 text-foreground" />}
          label="Categories"
          detail="Groups & categories"
          onPress={() => router.push("/settings/money/chart-of-accounts")}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={StoreIcon} className="size-5 text-foreground" />}
          label="Merchants"
          detail="Defaults & aliases"
          onPress={() => router.push("/settings/money/merchants")}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={ReceiptIcon} className="size-5 text-foreground" />}
          label="Bank rules"
          detail="Auto-categorize"
          onPress={() => router.push("/settings/money/bank-rules")}
        />
      </Section>

      <Section title="Taxes">
        <SettingsRow
          icon={<Icon as={ReceiptIcon} className="size-5 text-foreground" />}
          label="Planning & filing"
          detail="Estimates, payments and forms"
          onPress={() => router.push("/settings/money/taxes" as never)}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={Building2Icon} className="size-5 text-foreground" />}
          label="Tax profile"
          detail="Filing status"
          onPress={() => router.push("/settings/money/tax")}
          showSeparator
        />
        <SettingsRow
          icon={<Icon as={BriefcaseIcon} className="size-5 text-foreground" />}
          label="Entities"
          detail="LLCs & businesses"
          onPress={() => router.push("/settings/money/entities")}
        />
      </Section>
    </SheetScaffold>
  );
}
