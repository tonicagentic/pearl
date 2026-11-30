#!/usr/bin/env bash
# Build the signed-out cold-start intro from Get Down selects.
# Sources stay in Downloads; the repo only gets the encoded open + poster.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${GET_DOWN_CLIPS:-$HOME/Downloads/Get down_Final Clips}"
OUT_DIR="$ROOT/assets/intro"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/pearl-intro.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

VIDEO_OUT="$OUT_DIR/signed-out-intro.mp4"
POSTER_OUT="$OUT_DIR/signed-out-intro-poster.jpg"

if [[ ! -d "$SRC" ]]; then
  echo "Missing source folder: $SRC" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

# Hard-cut open (~12.2s). Timecodes refined for motion on the selects.
# Format: start,duration,relative-path
SEGMENTS=(
  "0.4,2.4,Clip 1.mp4"
  "5.5,1.8,Clip 2.mp4"
  "1.2,2.0,Cip 9.mov"
  "2.0,2.2,Clip 6.mp4"
  "3.0,2.2,Clip 11.mov"
  "2.5,1.6,Clip 4.mp4"
)

SCALE="scale=1280:544:force_original_aspect_ratio=decrease,pad=1280:544:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p"
COMMON=(-an -r 24 -c:v libx264 -preset medium -crf 23 -pix_fmt yuv420p -movflags +faststart)

list_file="$WORK/concat.txt"
: >"$list_file"

i=0
for spec in "${SEGMENTS[@]}"; do
  IFS=',' read -r start dur file <<<"$spec"
  src_path="$SRC/$file"
  if [[ ! -f "$src_path" ]]; then
    echo "Missing clip: $src_path" >&2
    exit 1
  fi
  seg="$WORK/seg-$(printf '%02d' "$i").mp4"
  echo "  [$i] $(basename "$file") @${start}s ×${dur}s"
  ffmpeg -y -hide_banner -loglevel error \
    -ss "$start" -t "$dur" -i "$src_path" \
    -vf "$SCALE" \
    "${COMMON[@]}" \
    "$seg"
  printf "file '%s'\n" "$seg" >>"$list_file"
  i=$((i + 1))
done

# Black open / close so splash and sign-in can fade cleanly.
black_open="$WORK/black-open.mp4"
black_close="$WORK/black-close.mp4"
ffmpeg -y -hide_banner -loglevel error \
  -f lavfi -i "color=c=black:s=1280x544:d=0.35:r=24" \
  "${COMMON[@]}" "$black_open"
ffmpeg -y -hide_banner -loglevel error \
  -f lavfi -i "color=c=black:s=1280x544:d=0.45:r=24" \
  "${COMMON[@]}" "$black_close"

final_list="$WORK/final.txt"
{
  printf "file '%s'\n" "$black_open"
  cat "$list_file"
  printf "file '%s'\n" "$black_close"
} >"$final_list"

tmp_out="$WORK/intro.mp4"
ffmpeg -y -hide_banner -loglevel error \
  -f concat -safe 0 -i "$final_list" \
  -c copy \
  "$tmp_out"

# Re-mux with +faststart after concat copy (moov at end otherwise).
ffmpeg -y -hide_banner -loglevel error \
  -i "$tmp_out" \
  -c copy -movflags +faststart \
  "$VIDEO_OUT"

ffmpeg -y -hide_banner -loglevel error \
  -ss 0.4 -i "$VIDEO_OUT" -frames:v 1 -q:v 3 \
  "$POSTER_OUT"

ls -lh "$VIDEO_OUT" "$POSTER_OUT"
ffprobe -v error -show_entries format=duration,size -of default=noprint_wrappers=1 "$VIDEO_OUT"
echo "Wrote $VIDEO_OUT"
