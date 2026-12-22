import { View } from "react-native";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Section } from "@/components/ui/section";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { getAppBuildDetail, getAppVersion } from "@/src/app-version";
import { openWebUrl } from "@/src/open-web-url";

const PRIVACY_URL = "https://pearl.diy/privacy";
const TERMS_URL = "https://pearl.diy/terms";
const HOMEPAGE_URL = "https://pearl.diy";
const SUPPORT_URL = "mailto:support@pearl.diy?subject=Pearl%20Support";
const REPOSITORY_URL = "https://github.com/tonicagentic/pearl";
const TONIC_AGENTIC_URL = "https://tonicagentic.com";

export function AboutScreen() {
  return (
    <SheetScaffold>
      <Section title="App">
        <SettingsRow
          label="Version"
          detail={getAppVersion()}
          showSeparator
        />
        <SettingsRow label="Build" detail={getAppBuildDetail()} />
      </Section>

      <Section title="Links">
        <SettingsRow
          label="Pearl homepage"
          detail="pearl.diy"
          onPress={() => openWebUrl(HOMEPAGE_URL)}
          showSeparator
        />
        <SettingsRow
          label="Contact support"
          detail="support@pearl.diy"
          onPress={() => openWebUrl(SUPPORT_URL)}
          showSeparator
        />
        <SettingsRow
          label="GitHub repository"
          detail="Open source"
          onPress={() => openWebUrl(REPOSITORY_URL)}
        />
      </Section>

      <Section
        title="Tonic Agentic"
        footer="Pearl is built by Tonic Agentic, an independent agentic software studio."
      >
        <SettingsRow
          label="Visit Tonic Agentic"
          detail="tonicagentic.com"
          onPress={() => openWebUrl(TONIC_AGENTIC_URL)}
        />
      </Section>

      <Section title="Legal">
        <SettingsRow
          label="Privacy policy"
          detail="pearl.diy"
          onPress={() => openWebUrl(PRIVACY_URL)}
          showSeparator
        />
        <SettingsRow
          label="Terms of service"
          detail="pearl.diy"
          onPress={() => openWebUrl(TERMS_URL)}
        />
      </Section>

      <View className="items-center px-4 pb-2">
        <Text
          variant="caption"
          tone="muted"
          className="text-center"
          numberOfLines={1}
        >
          Made by Tonic Agentic in Boulder and San Francisco
        </Text>
      </View>
    </SheetScaffold>
  );
}
