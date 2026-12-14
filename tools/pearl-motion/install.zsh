#!/bin/zsh
# Build a standalone local kit. Never replace an existing kit or its projects.
set -eu
kit=${1:-"$HOME/Movies/Pearl Motion"}
kit=${kit:a}
cd "${0:A:h}"
if [[ -e $kit ]]; then
  print -u2 "Choose a new installation folder; $kit already exists."
  exit 1
fi
blender=/Applications/Blender.app/Contents/MacOS/Blender
[[ -x $blender ]] && command -v ffmpeg >/dev/null && python3 -c 'import PIL' || {
  print -u2 "Building requires Blender 5.3, FFmpeg, and Python 3 with Pillow."
  exit 1
}

mkdir -p "$kit/Support"
cp scene.py shot.zsh "$kit/Support/"
cp README.md "$kit/Start Here.txt"
compile() {
  /usr/bin/osacompile -o "$kit/$2.app" -e "property workflow : \"$1\"" -e "$(<droplet.applescript)"
}
compile cards "Arrange Cards"
compile layout "Preserve Layout"
compile render "Render Movie"
python3 sample.py "$kit/Examples"
"$blender" -b --factory-startup --python-exit-code 1 -P "$kit/Support/scene.py" \
  -- cards "$kit/Pearl Motion.blend" "$kit/Examples/Cards"
print -r -- "Ready: $kit"
