import { useCallback, useState } from "react";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "@/components/ui/icons";

import { CreateBusinessModal } from "@/components/businesses/create-business-modal";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { BusinessesHubBody } from "@/components/businesses/businesses-hub-body";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import type { BusinessHubListItem } from "@/src/businesses-client";
import { queryKeys } from "@/src/query-client";
import {
  businessChromeLeading,
  drawerBusinessHref,
  overviewBusinessHref,
  type BusinessEntryFrom,
} from "@/src/overview-ui";

export function BusinessesScreen() {
  return <BusinessesScreenShell entryFrom="drawer" />;
}

export function BusinessesScreenShell({
  entryFrom,
  onBack,
}: {
  readonly entryFrom: BusinessEntryFrom;
  readonly onBack?: () => void;
}) {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const href =
    entryFrom === "drawer" ? drawerBusinessHref : overviewBusinessHref;
  const openCreate = useCallback(() => setCreateOpen(true), []);

  return (
    <>
      <ScreenChrome
        title="Businesses"
        leading={businessChromeLeading(entryFrom)}
        onBack={onBack}
        actions={[
          {
            label: "New business",
            systemImage: "plus",
            icon: PlusIcon,
            onPress: openCreate,
          },
        ]}
      >
        <BusinessesHubBody
          scrollable
          businessHref={href}
          contentBottom={hubListContentBottom({ withFab: false })}
          onCreateBusiness={openCreate}
        />
      </ScreenChrome>

      <CreateBusinessModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(createdId, hubs) => {
          setCreateOpen(false);
          queryClient.setQueryData<readonly BusinessHubListItem[]>(
            queryKeys.businesses,
            hubs,
          );
          void queryClient.invalidateQueries({ queryKey: queryKeys.businesses });
          router.push(href(createdId) as never);
        }}
      />
    </>
  );
}
