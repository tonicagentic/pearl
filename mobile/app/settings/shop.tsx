import { ShopScreen } from "@/components/settings/shop-screen";
import { RequireSignedIn } from "@/src/require-signed-in";

export default function Shop() {
  return <RequireSignedIn><ShopScreen /></RequireSignedIn>;
}
