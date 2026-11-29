"""Install a personal outdoor theme sampled from the 8px terrain-map PNG."""

import argparse
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw


SOURCE_DIGEST = '8a5f7c1b2e4b6ce14d9d73655296db7ebb0d63ddb179ba568291993e9d27d3fa'
PREVIOUS_ATLAS = '0594bc665a07a706574cf183d1fa8cc391b13bd408cf15186a32e4040a24e483'
OUTPUT = 'agent-office-atlas-outdoors.png'
GRASS = (99, 171, 63, 255)
NEAREST = Image.Resampling.NEAREST


def outdoor_atlas(source):
    # The coordinates below address the original 432×256, 8px-version map.
    # Decoding and hashing pixels accepts a lossless re-encoding of that same image.
    with Image.open(source) as original:
        if original.format != 'PNG' or original.size != (432, 256):
            raise ValueError('Expected the original 432×256 8px-version landscape PNG.')
        image = original.convert('RGBA')
    if sha256(image.tobytes()).hexdigest() != SOURCE_DIGEST:
        raise ValueError('This map has a different pixel layout from the supported outdoor theme.')
    sheet = Image.new('RGBA', (192, 368))

    def source_box(x, y, w=8, h=8):
        return image.crop((x, y, x + w, y + h))

    def put(index, artwork):
        resized = artwork.resize((16, 16), NEAREST)
        sheet.paste(resized, (index % 12 * 16, index // 12 * 16))

    def sprite(x, y, width, height):
        # Only erase grass connected to the exterior; green inside the outlined crowns is artwork.
        crop = source_box(x, y, width, height)
        padded = Image.new('RGBA', (width + 2, height + 2), GRASS)
        padded.paste(crop, (1, 1))
        ImageDraw.floodfill(padded, (0, 0), (0, 0, 0, 0))
        return padded.crop((1, 1, width + 1, height + 1))

    def tree(x, y, indices):
        crown = sprite(x, y, 24, 24)
        for i, index in enumerate(indices):
            left, top = i % 3 * 8, i // 3 * 8
            put(index, crown.crop((left, top, left + 8, top + 8)))

    def nine(indices, coordinates):
        for index, (x, y) in zip(indices, coordinates, strict=True):
            put(index, source_box(x, y))

    # Bright meadow, sprout and tiny red stone on the original green base.
    put(0, source_box(64, 16))
    put(1, source_box(368, 16))
    put(2, source_box(208, 64))
    put(43, source_box(272, 192))

    # NW, N, NE, W, centre, E, SW, S, SE. The road network in the source
    # has two outer bends; the two opposite outer corners use their reflection.
    road_ne = source_box(296, 184)
    road_sw = source_box(248, 200)
    put(12, road_ne.transpose(Image.Transpose.FLIP_LEFT_RIGHT))
    put(13, source_box(272, 184))
    put(14, road_ne)
    put(24, source_box(248, 160))
    put(25, source_box(272, 192))
    put(26, source_box(296, 208))
    put(36, road_sw)
    put(37, source_box(264, 200))
    put(38, road_sw.transpose(Image.Transpose.FLIP_LEFT_RIGHT))

    # All nine water cells come directly from the end of the western river.
    nine([265,266,267,268,264,269,270,271,272],
         [(56,192),(64,192),(104,192),(56,208),(80,208),(104,208),(56,224),(80,224),(104,224)])
    # Shaded meadow boundary, sampled clear of shrubs on the central patch.
    nine(range(216,225),
         [(112,128),(144,128),(160,128),(112,144),(128,144),(216,208),(112,184),(120,184),(216,216)])

    # Nine-slice terrace from the isolated, flat-topped cliff near the lower
    # left. Reflect the outer NW corner to omit overhanging shade from the
    # unrelated meadow to its northeast. Keep the full red face on the front rim.
    cliff_nw = source_box(132,212)
    put(196, cliff_nw)
    put(197, source_box(144,212))
    put(198, cliff_nw.transpose(Image.Transpose.FLIP_LEFT_RIGHT))
    put(199, source_box(132,224))
    put(200, source_box(144,224))
    put(201, source_box(172,224))
    for index, x in [(202,132),(203,144),(204,172)]:
        put(index, source_box(x,236,8,18))

    tree(376, 48, [6,7,8,18,19,20,30,31,32])
    tree(400, 8, range(230,239))
    put(4, sprite(368,16,8,8))
    put(5, sprite(280,40,8,8))
    put(28, sprite(80,16,24,24))
    put(29, sprite(208,64,8,8))
    # The standing stone keeps its tall, narrow silhouette inside a square host cell.
    stone = Image.new('RGBA',(24,24))
    stone.paste(sprite(112,65,8,18),(8,3))
    put(239, stone)
    put(240, sprite(368,16,8,8))
    return sheet


def install(source, profile):
    destination = profile.resolve() / 'tilesets' / OUTPUT
    if destination.resolve() != destination:
        raise ValueError('The output path resolves outside the profile or follows a link.')
    sheet = outdoor_atlas(source)
    encoded = BytesIO()
    sheet.save(encoded, format='PNG')
    contents = encoded.getvalue()
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Publish the complete new file. Fresh imports never replace existing data.
    # Upgrades only replace the exact known file made by the previous importer.
    with TemporaryDirectory(dir=destination.parent, prefix='.office-outdoors-') as staging:
        name = Path(staging) / OUTPUT
        name.write_bytes(contents)
        try:
            os.link(name, destination)
        except FileExistsError:
            current = destination.read_bytes()
            if current == contents:
                return destination
            if sha256(current).hexdigest() != PREVIOUS_ATLAS:
                raise ValueError('A different outdoor atlas already exists at '+str(destination))
            os.replace(name, destination)
    return destination


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Original 2qWZHE.png landscape map')
    default_profile = Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'StoryForge' / 'User Data'
    parser.add_argument('--profile', type=Path, default=default_profile, help='StoryForge user-data directory')
    args = parser.parse_args()
    print(install(args.source, args.profile))
