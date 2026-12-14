"""Draw original, fictional dashboard exports for both droplet examples (Pillow)."""

import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


root = Path(sys.argv[1])
cards = root / "Cards"
layout = root / "Layout"
for folder in (cards, layout):
    folder.mkdir(parents=True, exist_ok=True)

rng = random.Random(40)
white, muted, line = "#F4F5FF", "#939BB4", "#282937"
colors = ["#9589FF", "#50DEEF", "#7DF1B0", "#FFCB64", "#FF715D", "#EF70BD"]
font = Path(__file__).resolve().parents[2] / "fonts/aspekta/Aspekta-500.otf"


def label(x, y, text, size=26, color=muted):
    pen.text((x, y), text, font=ImageFont.truetype(str(font), size), fill=color, anchor="lt")


def dot(x, y, radius, color):
    pen.ellipse((x - radius, y - radius, x + radius, y + radius), fill=color)


def panel(w, title):
    global pen
    image = Image.new("RGBA", (w, 900))
    pen = ImageDraw.Draw(image)
    pen.rounded_rectangle((1, 1, w - 2, 898), 38, "#10111B", "#363646", 3)
    for i in range(3):
        pen.rounded_rectangle((58 + i * 13, 64 - i * 7, 65 + i * 13, 80), 3, colors[0])
    label(118, 48, title, 36, white)
    for i in range(3):
        dot(w - 90 + 15 * i, 67, 4, muted)
    pen.line((0, 128, w, 128), line, 2)
    return image


hero = panel(1440, "Workspace activity")
label(60, 180, "12,684", 78, white)
label(345, 214, "+18.6%", 32, colors[2])
label(1150, 204, "Last 30 days", 30)
pen.line([(1350, 213), (1360, 223), (1370, 213)], muted, 3)
for i in range(5):
    y = 320 + i * 105
    pen.line((130, y, 1370, y), line, 2)
    label(50, y - 12, str(100 - 25 * i))
for i in range(6):
    label(132 + 232 * i, 787, f"Jun {1 + i * 5:02}")
for i in range(1200):
    t = rng.random()
    value = 0.15 + 0.53 * t + 0.12 * math.sin(15 * t) + rng.gauss(0, 0.105)
    color = colors[min(5, max(0, int(6 * t + rng.gauss(0, 0.45))))]
    dot(140 + t * 1220, 739 - 420 * max(0, min(1, value)), rng.choice([2, 3, 4, 6]), color)
hero.save(cards / "01 Workspace activity.png")

events = panel(1150, "Live events")
for i, text in enumerate(["Research indexed", "Note published", "Summary created", "Source added", "Report shared", "Sync finished"]):
    y = 192 + i * 118
    dot(79, y + 15, 13, colors[i])
    label(134, y, text, 34, white)
    label(860, y + 3, f"14:{52 - i * 7:02}:08", 30)
    pen.line((60, y + 74, 1090, y + 74), line, 2)
events.save(cards / "02 Live events.png")

traffic = panel(1520, "Sources")
for i, text in enumerate(["Documents", "Web", "Conversations", "Notes"]):
    dot(74 + i * 350, 212, 9, colors[i])
    label(100 + i * 350, 195, text, 30, white)
for i in range(56):
    x, y = 60 + 25 * i, 828
    for color in colors[:4]:
        height = int(rng.uniform(22, 125) * (1 + 0.19 * math.cos(i / 3)))
        pen.rounded_rectangle((x, y - height, x + 16, y), 5, color)
        y -= height + 8
traffic.save(cards / "04 Sources.png")

clusters = panel(1440, "Topic clusters")
for i in range(310):
    x = rng.uniform(60, 1380)
    y = 500 + 135 * math.sin(x / 185) + rng.gauss(0, 96)
    if 180 < y < 850:
        dot(x, y, rng.choice([4, 6, 8, 9]), rng.choice(colors))
clusters.save(cards / "03 Topic clusters.png")

base = Image.new("RGBA", (2800, 1380), "#080913")
base.alpha_composite(traffic.resize((1216, 720)), (74, 570))
base.save(layout / "00-base.png")
for image, pos, name in [(events, (105, 70), "01 Events"), (hero, (1300, 230), "02 Hero activity")]:
    overlay = Image.new("RGBA", base.size)
    overlay.alpha_composite(image, pos)
    overlay.save(layout / f"{name}.png")
