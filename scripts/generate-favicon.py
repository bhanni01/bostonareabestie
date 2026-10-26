"""Builds src/app/favicon.ico (16, 32, 48 px) from the generated brand icon.

Next can't generate favicon.ico from code, so this script renders it from the
/apple-icon route (src/app/apple-icon.tsx) and rounds the corners like icon.tsx.
Rerun after changing the brand color or letter:

    npm run build && PORT=3100 npm run start &
    python3 scripts/generate-favicon.py http://localhost:3100

Needs Pillow (pip install pillow).
"""

import io
import sys
import urllib.request

from PIL import Image, ImageDraw

base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3100"
with urllib.request.urlopen(f"{base}/apple-icon") as res:
    src = Image.open(io.BytesIO(res.read())).convert("RGBA")

size = 256
img = src.resize((size, size), Image.LANCZOS)
mask = Image.new("L", (size, size), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=size // 4, fill=255)
img.putalpha(mask)

out = "src/app/favicon.ico"
img.save(out, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
print(f"wrote {out}")
