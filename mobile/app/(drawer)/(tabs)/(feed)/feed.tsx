import { FeedScreen } from "@/components/feed/feed-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function FeedRoute() {
  return (
    <RequireSignedIn>
      <FeedScreen />
    </RequireSignedIn>
  );
}
