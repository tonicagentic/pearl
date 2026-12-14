#!/bin/zsh
# Finder's PATH doesn't include Homebrew. Return just the finished file to the droplet.
set -eu
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
support=${0:A:h}
kit=${support:h}
blender=/Applications/Blender.app/Contents/MacOS/Blender
mode=$1
shift

fail() {
  print -u2 -r -- "$1"
  exit 1
}

[[ -x $blender ]] || fail "Install Blender 5.3 in Applications first."
stamp=$(date +'%Y-%m-%d %H.%M.%S')
case $mode in
  cards|layout)
    mkdir -p "$kit/Shots"
    dest=$(mktemp -d "$kit/Shots/$stamp $mode.XXXXXX")
    output="$dest/Glide.blend"
    if ! "$blender" -b --factory-startup --python-exit-code 1 -P "$support/scene.py" \
        -- "$mode" "$output" "$@" > "$dest/Import.log" 2>&1 || [[ ! -s $output ]]; then
      reason=$(awk '/^Pearl Motion: / {print; exit}' "$dest/Import.log")
      fail "${reason:-Import failed. See $dest/Import.log}"
    fi
    ;;
  render)
    (( $# == 1 )) && [[ -f $1 && ${1:e:l} == blend ]] || fail "Drop one saved .blend file."
    (( $+commands[ffmpeg] )) || fail "Install FFmpeg with Homebrew before rendering."
    mkdir -p "$kit/Movies"
    dest=$(mktemp -d "$kit/Movies/$stamp.XXXXXX")
    output="$dest/${1:t:r}.mp4"
    mkdir "$dest/Frames"
    "$blender" -b --factory-startup --disable-autoexec "${1:A}" -F PNG \
      -o "$dest/Frames/shot-####" -s 1 -e 180 -j 1 -a > "$dest/Render.log" 2>&1 \
      || fail "Blender render failed. See $dest/Render.log"
    frames=("$dest"/Frames/shot-????.png(N))
    (( ${#frames} == 180 )) || fail "Incomplete render. See $dest/Render.log"
    ffmpeg -nostdin -v error -n -framerate 30 -start_number 1 -i "$dest/Frames/shot-%04d.png" \
      -c:v libx264 -crf 15 -preset medium -vf 'scale=out_color_matrix=bt709,format=yuv420p' \
      -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart \
      "$output" >> "$dest/Render.log" 2>&1 || fail "Encoding failed. PNGs saved in $dest/Frames"
    # Only remove frames from this private render directory after successful encoding.
    rm -- "${frames[@]}"
    rmdir "$dest/Frames"
    ;;
  *) fail "Expected cards, layout or render." ;;
esac
print -r -- "$output"
