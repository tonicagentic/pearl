import { useCallback, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "@/components/ui/icons";

import { HubScrollTopFade } from "@/components/home/hub-scroll-top-fade";
import { CreateBusinessModal } from "@/components/businesses/create-business-modal";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { BOTTOM_CHROME_FADE } from "@/components/navigation/native-tab-layout";
import { BusinessesHubBody } from "@/components/businesses/businesses-hub-body";
import {
  HUB_NAV_GAP,
  hubListContentBottom,
} from "@/components/ui/hub-list-padding";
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
        <View style={{ flex: 1 }}>
          <BusinessesHubBody
            scrollable
            businessHref={href}
            contentTop={HUB_NAV_GAP}
            contentBottom={hubListContentBottom({ withFab: false })}
            onCreateBusiness={openCreate}
          />
          <HubScrollTopFade height={BOTTOM_CHROME_FADE} />
        </View>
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
