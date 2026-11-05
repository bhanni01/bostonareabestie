# Usage: python3 .qa/seo/compare.py <labelA> <labelB>
# Compares the landing screenshots pixel by pixel. Exit 1 if more than 0.1% differ.
import sys
from PIL import Image, ImageChops
a, b = sys.argv[1], sys.argv[2]
worst = 0.0
for w in (390, 1440):
    x = Image.open(f".qa/seo/landing-{a}-{w}.png").convert("RGB")
    y = Image.open(f".qa/seo/landing-{b}-{w}.png").convert("RGB")
    if x.size != y.size:
        print(f"{w}: size differs {x.size} vs {y.size}"); sys.exit(1)
    d = ImageChops.difference(x, y).convert("L").point(lambda v: 255 if v > 24 else 0)
    n = d.histogram()[255]
    pct = 100 * n / (x.size[0] * x.size[1])
    worst = max(worst, pct)
    print(f"{w}: {n} px differ ({pct:.3f}%)")
    if n: d.save(f".qa/seo/diff-{a}-{b}-{w}.png")
sys.exit(1 if worst > 0.1 else 0)
