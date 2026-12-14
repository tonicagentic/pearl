# Pearl Motion

Try it: open `Pearl Motion.blend`, press F12 (Fn–F12 on some keyboards)
for the final camera view, or scrub frames 1–180. For a new movie, drop
`Examples/Cards` on `Arrange Cards.app`. Save your edits, then drag that
shot's `Glide.blend` onto `Render Movie.app`. No Terminal needed.

## Export from Figma

Use sRGB PNGs, preferably at 2× or 3×. Keep the export scale consistent.
The apps accept a folder (top-level PNGs only) or multiple files. Double-click
an app to use a picker instead. Keep the apps beside the Support folder.

- **Arrange Cards**: export cropped cards, panels or screenshots. Use short
  numbered names like `01 Search.png`, `02 Filters.png`, `03 Result.png`.
  The lowest number is the hero. Unnumbered files follow alphabetically.
  Similar aspect ratios and tight outer bounds make the most even rows.
- **Preserve Layout**: duplicate the same full Figma frame for each layer.
  Export the background without the overlays as `00-base.png`. On each
  duplicate, turn off the frame fill and hide everything except the desired
  overlay. Export the *frame*, not the selection, as `01 Toolbar.png`,
  `02 Hero result.png`, etc. Keep all four edges identical. Higher numbers
  sit on top. Put `hero` in just one overlay's name to frame its visible
  bounds; otherwise the last overlay wins. Avoid full-screen shadows or
  scrims in the hero export. See `Examples/Layout`.

Each import creates a separate folder in `Shots` and opens the result.
Textures are packed: re-exporting a PNG won't change past shots. To revise
artwork, drop the updated set again. Use Save As before editing the template.

## Tune the camera

The scene opens at frame 154. In the Outliner select `01 • Shot controls`,
then Object Properties → Custom Properties. Use the camera view (View →
Cameras → Active Camera) and Rendered shading; F12 includes the final
compositor glow and grain.

- RGB pixels: ±0.30 at the final 1080p framing. Set to zero for a clean
  comparison. Adjust RGB multiplier on an original under Layers to change
  just that artwork and its linked copies. The green channel keeps coverage.
- Travel: 1 is the diagonal glide, 0 keeps only the pull-back. Focus trim
  shifts focus in metres; try ±0.005. Aperture is the final f-stop: lower
  values soften the surroundings, higher values sharpen more of the UI.
- `02 • Motion curves` holds the timing keys. Start at 1, pull focus around
  52, land on the feature by 130, hold from 154. The preset is 6 s at 30 fps.

## Output

Render Movie reads the last saved .blend from disk and renders frames 1–180
at 30 fps. Keep the preset at 1920×1080. Allow about 1 GB of scratch space.
Each run gets a new folder under `Movies` with the MP4 and a render log.
Intermediate PNGs are removed after successful encoding. For a different
duration or to keep the PNGs, use Blender's Render → Render Animation instead
(outputs to `Frames` beside the project).

## Build from the Pearl repository

Run `zsh tools/pearl-motion/install.zsh` (optionally pass a new destination
folder). Default: `~/Movies/Pearl Motion`. Requires Blender 5.3 in Applications,
FFmpeg from Homebrew, and Python 3 with Pillow for drawing the example PNGs.
The installed apps need only Blender and FFmpeg. No plugins, network access,
or changes to Blender preferences are needed.
