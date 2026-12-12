import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";

const AVATAR_SIZE = 256;
const AVATAR_JPEG_QUALITY = 0.78;
/** Guard against unexpectedly huge base64 payloads (~260 KB decoded). */
const MAX_DATA_URL_LENGTH = 360_000;

export type PickedPhotoAsset = {
  readonly uri: string;
  readonly width?: number | null;
  readonly height?: number | null;
};

/**
 * Center-crop to a square and downscale to 256×256 JPEG so the avatar fits
 * cleanly in better-auth's `user.image` field with zero Blob expiry.
 */
export async function encodeProfilePhotoDataUrl(
  asset: PickedPhotoAsset,
): Promise<string> {
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    const width =
      typeof asset.width === "number" && asset.width > 0 ? asset.width : null;
    const height =
      typeof asset.height === "number" && asset.height > 0
        ? asset.height
        : null;

    if (width && height && width !== height) {
      const side = Math.min(width, height);
      context.crop({
        originX: Math.floor((width - side) / 2),
        originY: Math.floor((height - side) / 2),
        width: side,
        height: side,
      });
    }
    context.resize({ width: AVATAR_SIZE, height: AVATAR_SIZE });

    const rendered = await context.renderAsync();
    try {
      const saved = await rendered.saveAsync({
        format: SaveFormat.JPEG,
        compress: AVATAR_JPEG_QUALITY,
        base64: true,
      });
      if (!saved.base64) {
        throw new Error("Could not encode photo.");
      }
      const dataUrl = `data:image/jpeg;base64,${saved.base64}`;
      if (dataUrl.length > MAX_DATA_URL_LENGTH) {
        throw new Error("Photo is too large. Choose a smaller image.");
      }
      return dataUrl;
    } finally {
      rendered.release();
    }
  } finally {
    context.release();
  }
}

/** Persist `user.image` via better-auth's `/api/auth/update-user`. */
export async function updateAccountPhoto(
  image: string | null,
): Promise<void> {
  const credential = getAuthCookie();
  const response = await fetch(`${AGENT_URL}/api/auth/update-user`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(credential ? { authorization: `Bearer ${credential}` } : {}),
    },
    body: JSON.stringify({ image }),
  });

  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Signed out. Sign in again.");
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string;
      error?: { message?: string } | string;
    } | null;
    const detail =
      (typeof body?.error === "string"
        ? body.error
        : body?.error?.message) ??
      body?.message ??
      "Could not update photo.";
    throw new Error(detail);
  }
}
