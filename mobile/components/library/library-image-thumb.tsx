import { View } from "react-native";
import { Image } from "@/components/ui/image";
import {
  artifactAuthHeaders,
  artifactContentUrl,
  useArtifactImageUri,
} from "@/src/artifacts-client";

/** 40×40 thumb for Space-style image list rows. */
export function LibraryImageThumb({
  pathname,
  mutedColor,
}: {
  readonly pathname: string;
  readonly mutedColor: string;
}) {
  const uri = useArtifactImageUri(pathname);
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
        source={
          uri.startsWith("file:")
            ? { uri }
            : {
                uri: artifactContentUrl(pathname),
                headers: artifactAuthHeaders(),
              }
        }
        style={{ width: 40, height: 40 }}
        contentFit="cover"
      />
    </View>
  );
}
