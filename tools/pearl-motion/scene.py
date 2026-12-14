"""Blender 5.3 scene generator. Run with --python scene.py -- MODE OUTPUT INPUT..."""

import math
import re
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector


# Metres. At the final mark, one horizontal output pixel spans WIDTH / 1920.
WIDTH = 0.36
YAW = math.radians(-38)
TILT = math.radians(55)
RIGHT = Vector((math.cos(YAW), math.sin(YAW), 0))
ACROSS = Vector((-RIGHT.y, RIGHT.x, 0))
BACK = Vector((0, 0, math.cos(TILT))) - ACROSS * math.sin(TILT)


def load_layers(mode, inputs):
    paths = set()
    for item in map(Path, inputs):
        for path in item.iterdir() if item.is_dir() else [item]:
            if path.is_file() and path.suffix.lower() == ".png" and not path.name.startswith("."):
                paths.add(path.resolve())
    if not paths:
        raise ValueError("Drop PNG files or a folder containing PNGs.")

    def order(path):
        match = re.match(r"\d+", path.name)
        return (int(match[0]) if match else math.inf, path.name.lower(), str(path))

    files = sorted(paths, key=order)
    hero = 0
    if mode == "layout":
        if files[0].name.lower() != "00-base.png" or len(files) < 2:
            raise ValueError("Provide 00-base.png and at least one full-frame overlay.")
        heroes = [i for i, p in enumerate(files) if "hero" in p.stem.lower()]
        if len(heroes) > 1:
            raise ValueError("Only one overlay can have 'hero' in its filename.")
        hero = heroes[0] if heroes else len(files) - 1
    images = []
    for path in files:
        image = bpy.data.images.load(str(path))
        w, h = image.size
        if not w or not h:
            raise ValueError(f"Can't decode {path.name}. Export it again as PNG.")
        if mode == "layout" and images and (w, h) != tuple(images[0].size):
            a, b = images[0].size
            raise ValueError(f"{path.name} is {w}×{h}. Export every layer at {a}×{b} like 00-base.png.")
        image.alpha_mode = "STRAIGHT"
        image.colorspace_settings.name = "sRGB"
        image.pack()
        images.append(image)
    return images, hero


def bounds(image):
    # Blender stores the bottom row first. Ignore the tails of faint drop shadows.
    w, h = image.size
    pixels = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    alpha = pixels.reshape(h, w, 4)[:, :, 3]
    mask = alpha > min(0.1, alpha.max() / 2)
    if not mask.any():
        raise ValueError(f"{image.name} is completely transparent.")
    x = np.flatnonzero(mask.any(axis=0))
    y = np.flatnonzero(mask.any(axis=1))
    return (x[0] + x[-1] + 1 - w) / 2, (y[0] + y[-1] + 1 - h) / 2, x[-1] + 1 - x[0], y[-1] + 1 - y[0]


def prop(obj, name, value, low, high, description):
    obj[name] = value
    obj.id_properties_ui(name).update(min=low, max=high, description=description)


def drive(target, path, expression, variables, index=-1):
    # Simple expressions work without enabling Python auto-execution in the saved shot.
    driver = target.driver_add(path, index).driver
    for key, (obj, field) in variables.items():
        var = driver.variables.new()
        var.name = key
        var.targets[0].id = obj
        var.targets[0].data_path = f'["{field}"]'
    driver.expression = expression


def rig(scene):
    def empty(name):
        obj = bpy.data.objects.new(name, None)
        scene.collection.objects.link(obj)
        obj.empty_display_size = 0.02
        return obj

    controls = empty("01 • Shot controls")
    prop(controls, "RGB pixels", 0.3, 0, 3, "Red and blue offset at the final mark, in 1080p pixels")
    prop(controls, "Travel", 1.0, 0, 1.5, "Glide length; zero leaves only the dolly")
    prop(controls, "Focus trim", 0.0, -0.2, 0.2, "Focus correction in metres, positive away from lens")
    prop(controls, "Aperture", 13.0, 1, 64, "Final f-stop; lower for a softer field")
    motion = empty("02 • Motion curves")
    for name, keys in {
        "Glide": [(1, 1.0), (66, 0.49), (154, 0.0)],
        "Dolly": [(1, 0.29), (82, 0.78), (154, 1.0)],
        "Near focus": [(1, 0.004), (46, 0.019), (117, 0.0)],
        "Iris": [(1, 0.26), (52, 0.33), (130, 1.0)],
    }.items():
        for frame, value in keys:
            motion[name] = value
            motion.keyframe_insert(data_path=f'["{name}"]', frame=frame)

    lens = bpy.data.cameras.new("Macro • 110 mm")
    lens.lens = 110
    lens.clip_start, lens.clip_end = 0.15, 5
    lens.dof.use_dof = True
    lens.dof.aperture_ratio = 1.12
    cam = bpy.data.objects.new("03 • Glide", lens)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.rotation_euler = (TILT, 0, YAW)
    distance = WIDTH * lens.lens / lens.sensor_width
    start = Vector((-0.428, -0.005, 0))
    for axis in range(3):
        drive(cam, "location", f"{distance * BACK[axis]}*zoom + {start[axis]}*t*travel",
              {"zoom": (motion, "Dolly"), "t": (motion, "Glide"), "travel": (controls, "Travel")}, axis)
    drive(lens.dof, "focus_distance", f"{distance}*zoom - near + trim",
          {"zoom": (motion, "Dolly"), "near": (motion, "Near focus"), "trim": (controls, "Focus trim")})
    drive(lens.dof, "aperture_fstop", "max(0.7, iris*stop)",
          {"iris": (motion, "Iris"), "stop": (controls, "Aperture")})
    for label, frame in [("Macro", 1), ("Pull focus", 52), ("Hero", 130), ("Hold", 154)]:
        scene.timeline_markers.new(label, frame=frame)
    return controls


def node(tree, kind, x, y, label=""):
    n = tree.nodes.new(kind)
    n.location = x, y
    n.label = label
    return n


def surface(image, layer, controls, w, h):
    mat = bpy.data.materials.new(image.name)
    tree = mat.node_tree
    tree.nodes.clear()
    link = tree.links.new
    uv = node(tree, "ShaderNodeTexCoord", -1100, 100)
    # Blender can snap driven socket values below 0.0001 to zero. Drive pixels
    # and do the conversion to tiny UV offsets inside the shader instead.
    offset = node(tree, "ShaderNodeVectorMath", -1100, -220, "Screen-right in UV space")
    offset.name = "RGB pixels to UV"
    offset.operation = "SCALE"
    offset.inputs[0].default_value = (WIDTH / 1920 * RIGHT.x / w, WIDTH / 1920 * RIGHT.y / h, 0)
    drive(offset.inputs["Scale"], "default_value", "amount * local",
          {"amount": (controls, "RGB pixels"), "local": (layer, "RGB multiplier")})

    combine = node(tree, "ShaderNodeCombineColor", -80, 100, "Recombine before lens blur")
    textures = []
    for i, operation in enumerate(("ADD", None, "SUBTRACT")):
        y = (1 - i) * 400
        coords = uv.outputs["UV"]
        if operation:
            shift = node(tree, "ShaderNodeVectorMath", -850, y)
            shift.operation = operation
            link(coords, shift.inputs[0])
            link(offset.outputs[0], shift.inputs[1])
            coords = shift.outputs[0]
        tex = node(tree, "ShaderNodeTexImage", -640, y, ("Red", "Green + coverage", "Blue")[i])
        tex.image = image
        tex.extension = "EXTEND"
        link(coords, tex.inputs[0])
        split = node(tree, "ShaderNodeSeparateColor", -320, y)
        link(tex.outputs["Color"], split.inputs[0])
        link(split.outputs[i], combine.inputs[i])
        textures.append(tex)

    # Fall back to the original color if a shifted tap hits transparent padding.
    # Using all three alpha outputs also keeps Blender's color taps straight.
    red, center, blue = textures
    edge = node(tree, "ShaderNodeMath", -80, 360, "Edge protection")
    edge.operation = "MINIMUM"
    link(red.outputs["Alpha"], edge.inputs[0])
    link(blue.outputs["Alpha"], edge.inputs[1])
    color = node(tree, "ShaderNodeMix", 130, 220)
    color.data_type = "RGBA"
    link(edge.outputs[0], color.inputs[0])
    link(center.outputs["Color"], color.inputs[6])
    link(combine.outputs[0], color.inputs[7])
    emit = node(tree, "ShaderNodeEmission", 360, 100)
    link(color.outputs[2], emit.inputs[0])
    info = node(tree, "ShaderNodeObjectInfo", 130, -100)
    link(info.outputs["Alpha"], emit.inputs[1])
    transparent = node(tree, "ShaderNodeBsdfTransparent", 360, 270)
    mix = node(tree, "ShaderNodeMixShader", 580, 200)
    link(center.outputs["Alpha"], mix.inputs[0])
    link(transparent.outputs[0], mix.inputs[1])
    link(emit.outputs[0], mix.inputs[2])
    link(mix.outputs[0], node(tree, "ShaderNodeOutputMaterial", 800, 200).inputs[0])
    return mat


def field(scene, controls, mode, images, hero):
    layers = bpy.data.collections.new("Layers • edit here")
    repeats = bpy.data.collections.new("Surround • linked copies")
    scene.collection.children.link(layers)
    scene.collection.children.link(repeats)
    layout = mode == "layout"
    if layout:
        x, y, bw, bh = bounds(images[hero])
    else:
        bw, bh = images[hero].size
    unit = min(0.226 / bw, 0.158 / bh)
    gap = 0.009
    originals = []
    for i, image in enumerate(images):
        iw, ih = image.size
        scale = unit if layout or i == hero else min(0.225 / iw, 0.158 / ih)
        w, h = iw * scale, ih * scale
        mesh = bpy.data.meshes.new(image.name)
        corners = [(0, 0), (1, 0), (1, 1), (0, 1)]
        mesh.from_pydata([((u - 0.5) * w, (v - 0.5) * h, 0) for u, v in corners], [], [(0, 1, 2, 3)])
        uv = mesh.uv_layers.new()
        for loop, xy in zip(uv.data, corners):
            loop.uv = xy
        obj = bpy.data.objects.new(("Hero • " if i == hero else "") + image.name, mesh)
        layers.objects.link(obj)
        prop(obj, "RGB multiplier", 1.0, 0, 4, "Local split, including linked copies")
        mesh.materials.append(surface(image, obj, controls, w, h))
        if layout:
            obj.location = (-x * unit, -y * unit, (i - hero) * 0.00001)
        originals.append((obj, w, h))

    # Fill in both directions so the field extends beyond the entire camera move.
    def repeat(src, dx, dy):
        copy = src.copy()
        del copy["RGB multiplier"]
        repeats.objects.link(copy)
        copy.location += Vector((dx, dy, 0))
        copy.color[3] = 0.38

    if layout:
        pitch_x, pitch_y = w + gap, h + gap
        for row in range(-math.ceil(0.48 / pitch_y), math.ceil(0.48 / pitch_y) + 1):
            for col in range(-math.ceil(0.85 / pitch_x), math.ceil(0.48 / pitch_x) + 1):
                if row or col:
                    for src, _, _ in originals:
                        repeat(src, col * pitch_x, row * pitch_y)
        return

    # Lay out the source cards once, then tile them. Even large batches have
    # exactly one editable original per export, never a stack at the origin.
    pitch_y = max(h for _, _, h in originals) + gap
    pitch_x = sum(w + gap for _, w, _ in originals)
    cursor = -originals[0][1] / 2
    for i, (src, w, _) in enumerate(originals):
        src.location.x = cursor + w / 2
        if i:
            src.color[3] = 0.46
        cursor += w + gap
    rows = math.ceil(0.42 / pitch_y)
    for row in range(-rows, rows + 1):
        offset = (row * 0.19) % pitch_x
        for src, w, _ in originals:
            x = src.location.x + offset
            left = math.floor((-0.88 - x) / pitch_x)
            right = math.ceil((0.48 - x) / pitch_x)
            for col in range(left, right + 1):
                if (row or col) and -0.88 < x + col * pitch_x < 0.48:
                    repeat(src, offset + col * pitch_x, row * pitch_y)


def finish(scene):
    tree = bpy.data.node_groups.new("Lens finish", "CompositorNodeTree")
    scene.compositing_node_group = tree
    tree.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    link = tree.links.new
    source = node(tree, "CompositorNodeRLayers", -520, 240)
    glow = node(tree, "CompositorNodeGlare", -220, 240, "Highlight bloom")
    for name, value in (("Type", "Fog Glow"), ("Threshold", 0.22), ("Size", 0.34), ("Strength", 0.22)):
        glow.inputs[name].default_value = value
    link(source.outputs["Image"], glow.inputs["Image"])
    coords = node(tree, "CompositorNodeImageCoordinates", -520, -180)
    noise = node(tree, "ShaderNodeTexWhiteNoise", -220, -180, "Fine stationary grain")
    link(coords.outputs["Pixel"], noise.inputs[0])
    mix = node(tree, "ShaderNodeMix", 80, 240)
    mix.data_type = "RGBA"
    mix.blend_type = "ADD"
    mix.inputs[0].default_value = 0.0012
    link(glow.outputs["Image"], mix.inputs[6])
    link(noise.outputs[0], mix.inputs[7])
    link(mix.outputs[2], node(tree, "NodeGroupOutput", 340, 240).inputs[0])


def build(mode, output, *inputs):
    if mode not in ("cards", "layout") or Path(output).exists():
        raise ValueError("Choose cards or layout and a new output path.")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    images, hero = load_layers(mode, inputs)
    scene = bpy.context.scene
    scene.name = "Pearl • " + mode
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 16
    scene.eevee.use_shadows = False
    scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
    scene.render.resolution_percentage = 100
    scene.render.fps = 30
    scene.frame_end = 180
    scene.render.filepath = "//Frames/shot-"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.compression = 15
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("Ink")
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.0005, 0.0006, 0.0018, 1)
    controls = rig(scene)
    field(scene, controls, mode, images, hero)
    finish(scene)
    scene.frame_set(154)
    bpy.context.view_layer.objects.active = controls
    controls.select_set(True)
    for area in bpy.context.screen.areas:
        space = area.spaces.active
        if area.type == "VIEW_3D":
            space.region_3d.view_perspective = "CAMERA"
            space.overlay.show_overlays = False
            space.shading.type = "MATERIAL"
            space.shading.use_scene_world = True
        elif area.type == "PROPERTIES":
            space.context = "OBJECT"
    bpy.ops.wm.save_as_mainfile(filepath=output)


if __name__ == "__main__":
    try:
        build(*sys.argv[sys.argv.index("--") + 1:])
    except Exception as error:
        print(f"Pearl Motion: {error}", flush=True)
        raise
