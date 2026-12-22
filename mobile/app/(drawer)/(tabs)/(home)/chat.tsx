import { Redirect } from "expo-router";

/**
 * Legacy handoff URL. Home owns the only ChatScreen, so this route redirects
 * instead of mounting a second live surface over the same store.
 */
export default function ChatRoute() {
  return <Redirect href="/" />;
}
