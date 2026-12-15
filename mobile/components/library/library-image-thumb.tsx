import { View } from "react-native";
import { Image } from "@/components/ui/image";
import { Icon } from "@/components/ui/icon";
import { ImageIcon } from "@/components/ui/icons";
import {
  artifactAuthHeaders,
  useArtifactImageUri,
} from "@/src/artifacts-client";

/** 40×40 thumb for Space-style image list rows. */
export function LibraryImageThumb({
  pathname,
  version,
  mutedColor,
}: {
  readonly pathname: string;
  readonly version: string;
  readonly mutedColor: string;
}) {
  const uri = useArtifactImageUri(pathname, version);
  if (!uri) return <Icon as={ImageIcon} className="size-5 text-muted-foreground" />;
  return (
    <View
      style={{
        width: 40,
        height: 40,
        borderRadius: 10,
        overflow: "hidden",
        backgroundColor: mutedColor,
      }}
    >
      <Image
        cachePolicy="memory"
        source={
          uri.startsWith("data:")
            ? { uri }
            : {
                uri,
                headers: artifactAuthHeaders(),
              }
        }
        style={{ width: 40, height: 40 }}
        contentFit="cover"
      />
    </View>
  );
}
