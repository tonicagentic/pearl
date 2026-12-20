import { transcribe } from "ai";

import {
  downloadDriveFileBytes,
  getDriveFileMetadata,
} from "@/lib/agent/drive-api";
import { isDriveAudioMime } from "@/lib/drive/file-ref";
import { DRIVE_AUDIO_TRANSCRIBE_MAX_BYTES } from "@/lib/drive/proxy";

const TRANSCRIPTION_MODEL = "openai/whisper-1";

export type DriveAudioTranscript = {
  readonly file: {
    readonly id: string;
    readonly name: string;
    readonly mimeType: string;
  };
  readonly transcript: string;
};

export async function transcribeDriveAudio(
  token: string,
  fileId: string,
  abortSignal?: AbortSignal,
): Promise<DriveAudioTranscript> {
  const file = await getDriveFileMetadata(token, fileId);
  if (!isDriveAudioMime(file.mimeType, file.name)) {
    throw new Error(
      `${file.name} is not an audio file. Use read_drive_file for documents.`,
    );
  }
  const { bytes } = await downloadDriveFileBytes(token, fileId, {
    maxBytes: DRIVE_AUDIO_TRANSCRIBE_MAX_BYTES,
  });
  const { text } = await transcribe({
    model: TRANSCRIPTION_MODEL,
    audio: bytes,
    abortSignal,
  });
  return {
    file: { id: file.id, name: file.name, mimeType: file.mimeType },
    transcript: text.trim(),
  };
}
