import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/ui/text";
import { openWebUrlExternally } from "@/src/open-web-url";

const PRIVACY_URL = "https://pearl.diy/privacy";
const TERMS_URL = "https://pearl.diy/terms";

/**
 * Guideline 3.1.2 disclosure for Pearl Monthly. Shown on the subscribe gate,
 * Profile → Billing subscribe section, and the ASC screenshot screen.
 */
export function AppleSubscriptionDisclosure() {
  return (
    <View style={styles.wrap} accessibilityRole="summary">
      <Text variant="secondary" tone="muted" style={styles.body}>
        Pearl Monthly is an auto-renewable subscription at $29.99 per month and
        includes $10 of usage. Payment is charged to your Apple ID at
        confirmation. The subscription renews unless you cancel at least 24
        hours before the end of the current period. Manage or cancel in Apple
        ID account settings.
      </Text>
      <View style={styles.links}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Privacy policy"
          onPress={() => openWebUrlExternally(PRIVACY_URL)}
        >
          <Text variant="caption" className="opacity-70 underline">
            Privacy
          </Text>
        </Pressable>
        <Text variant="caption" className="opacity-40">
          ·
        </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Terms of service"
          onPress={() => openWebUrlExternally(TERMS_URL)}
        >
          <Text variant="caption" className="opacity-70 underline">
            Terms
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  body: { lineHeight: 18 },
  links: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
