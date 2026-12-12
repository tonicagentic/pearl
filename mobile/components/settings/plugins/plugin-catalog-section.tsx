import type { ReactNode } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/text";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

import { CatalogFilter } from "./plugin-catalog-filter";

/**
 * Load a plugin catalog via TanStack Query (`queryKeys.pluginCatalog(kind)`);
 * `reload` re-fetches (Retry).
 */
export function useCatalogLoad<T>(
  kind: string,
  fetcher: () => Promise<T>,
  fallbackError: string,
) {
  const query = useQuery({
    queryKey: queryKeys.pluginCatalog(kind),
    queryFn: fetcher,
  });
  return {
    catalog: query.data ?? null,
    loading: query.isFetching,
    error: query.error ? queryErrorMessage(query.error, fallbackError) : null,
    reload: () => query.refetch(),
  };
}

/**
 * Shared Section scaffold for catalog lists: section heading + count, blurb,
 * optional filter, loading, error + retry, and the "not connected" message.
 */
export function PluginCatalogSection({
  title,
  count,
  description,
  filter,
  loading,
  error,
  onRetry,
  disconnectedMessage,
  children,
}: {
  readonly title: string;
  readonly count?: number;
  readonly description: string;
  readonly filter?: {
    readonly value: string;
    readonly onChange: (next: string) => void;
    readonly placeholder: string;
    readonly show: boolean;
  };
  /** True only on the first load (no catalog yet). */
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
  readonly disconnectedMessage?: string;
  readonly children?: ReactNode;
}) {
  const heading =
    count !== undefined && count > 0 ? `${title} · ${count}` : title;

  return (
    <Section title={heading}>
      <View className="gap-3 px-4 py-3.5">
        <Text variant="secondary" tone="muted">
          {description}
        </Text>

        {filter?.show ? (
          <CatalogFilter
            value={filter.value}
            onChange={filter.onChange}
            placeholder={filter.placeholder}
          />
        ) : null}

        {loading ? <LoadingCenter /> : null}

        {error ? (
          <View className="gap-2">
            <Text
              variant="secondary"
              tone="destructive"
              accessibilityRole="alert"
            >
              {error}
            </Text>
            <View className="self-start">
              <Button
                size="sm"
                variant="secondary"
                label="Retry"
                onPress={onRetry}
              />
            </View>
          </View>
        ) : null}

        {disconnectedMessage ? (
          <Text variant="secondary" tone="muted">
            {disconnectedMessage}
          </Text>
        ) : null}

        {children}
      </View>
    </Section>
  );
}
