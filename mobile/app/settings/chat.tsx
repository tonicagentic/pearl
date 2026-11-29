import { ChatScreen } from "@/components/settings/chat-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

/** Settings → Chat. Everyday chat capabilities hub. */
export default function ChatRoute() {
  return (
    <RequireSignedIn>
      <ChatScreen />
    </RequireSignedIn>
  );
}
