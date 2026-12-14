"""Run `python3 tools/pearl-motion/smoke.py` after installing the Mac kit."""

from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


kit = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "Movies/Pearl Motion"
blender = "/Applications/Blender.app/Contents/MacOS/Blender"


def launch(mode, *paths, error=None):
    result = subprocess.run(
        ["zsh", sandbox / "Support/shot.zsh", mode, *paths], capture_output=True, text=True
    )
    if error:
        assert result.returncode and error in result.stderr, result
        return
    assert not result.returncode, result.stderr
    output = Path(result.stdout.strip())
    assert output.is_file() and output.is_relative_to(sandbox)
    return output


check = """
import bpy
from pathlib import Path
s = bpy.context.scene
layers = bpy.data.collections["Layers • edit here"].objects
images = [img for img in bpy.data.images if img.source == "FILE"]
assert len(images) == len(layers) == 3
assert all(i.packed_file and not Path(bpy.path.abspath(i.filepath)).exists() for i in images)
assert layers[1].name.startswith("Hero • 01")
assert len({tuple(o.location.xy) for o in layers}) == 1
assert layers[0].location.z < layers[1].location.z < layers[2].location.z
s.frame_set(1)
assert s.camera.data.dof.focus_distance < 0.4
s.frame_set(154)
assert abs(s.camera.data.dof.focus_distance - 1.1) < 0.001
def shifts():
    result = []
    for layer in layers:
        node = layer.active_material.node_tree.nodes["RGB pixels to UV"]
        result.append(node.inputs[0].default_value[0] * node.inputs["Scale"].default_value)
    return result
assert all(0 < value < 0.0001 for value in shifts())
layers[1]["RGB multiplier"] = 0.0
layers[1].update_tag()
bpy.context.view_layer.update()
a, b, c = shifts()
assert a > 0 and b == 0 and c > 0
bpy.data.objects["01 • Shot controls"]["RGB pixels"] = 0.0
bpy.data.objects["01 • Shot controls"].update_tag()
bpy.context.view_layer.update()
assert not any(shifts())
bpy.ops.render.render()
"""

with tempfile.TemporaryDirectory(prefix="Pearl Motion ") as tmp:
    sandbox = Path(tmp).resolve()
    shutil.copytree(kit / "Support", sandbox / "Support")
    with tempfile.TemporaryDirectory(dir=sandbox) as source:
        exports = shutil.copytree(kit / "Examples", Path(source) / "Figma exports")
        cards, layout = exports / "Cards", exports / "Layout"
        first = launch("cards", cards)
        second = launch("cards", *sorted(cards.glob("*.png"), reverse=True))
        assert first != second and first.is_file()
        launch("layout", layout / "00-base.png", cards / "04 Sources.png", error="2800×1380")
        # A named hero should override the topmost overlay, even with an apostrophe.
        (layout / "01 Events.png").rename(layout / "01 Alex's Hero.png")
        (layout / "02 Hero activity.png").rename(layout / "02 Activity.png")
        packed = launch("layout", layout)
    subprocess.run([blender, "-b", "--factory-startup", "--disable-autoexec", packed,
                    "--python-exit-code", "1", "--python-expr", check], check=True)
    print("Passed: independent cards, layout validation, packed reopen, focus and RGB controls.")
