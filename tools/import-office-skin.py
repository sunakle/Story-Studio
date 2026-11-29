"""Import an owner's Modern Interiors and optional Pixel Plains art into a local StoryForge profile."""

import argparse
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

from PIL import Image


ARCHIVE_SHA256 = '1e38aae8896ec14764a5484a6d6a90a5026c233560ee97865dc8751053fba7f0'
BASE = 'Modern tiles_Free/'
STATIONS = {
    'queue': (128, 288, 176, 314),
    'browser': (48, 576, 80, 600),
    'analysis': (82, 583, 110, 608),
    'review': (210, 647, 238, 670),
    'archive': (160, 1094, 192, 1128),
}
ROOM_TILES = {
    # Exact source tiles in the 16px Room Builder sheet. Each room has its own floor and wall.
    'queue': ((192, 208), (16, 96)),
    'browser': ((192, 176), (16, 160)),
    'analysis': ((192, 144), (16, 288)),
    'review': ((192, 112), (16, 128)),
    'archive': ((192, 80), (16, 192)),
}


def encoded_crop(atlas, box):
    encoded = BytesIO()
    atlas.convert('RGBA').crop(box).save(encoded, format='PNG')
    return encoded.getvalue()


def extract_skin(archive):
    if archive.stat().st_size != 1100882 or sha256(archive.read_bytes()).hexdigest() != ARCHIVE_SHA256:
        raise ValueError('Expected the original Modern_Interiors_Free_v2.2.zip. No files installed.')
    assets = {}
    with ZipFile(archive) as package:
        for role, actor in [('collector', 'Adam'), ('reviewer', 'Amelia'), ('verifier', 'Alex')]:
            for output, action in [('walk', 'run'), ('idle', 'idle_anim')]:
                name = BASE + 'Characters_free/' + actor + '_' + action + '_16x16.png'
                assets[f'agent-office-{role}-{output}.png'] = package.read(name)
        directory = BASE + 'Interiors_free/16x16/'
        interior_data = package.read(directory + 'Interiors_free_16x16.png')
        assets['agent-office-atlas-interior.png'] = interior_data
        with Image.open(BytesIO(interior_data)) as atlas:
            for station, box in STATIONS.items():
                assets['agent-office-' + station + '.png'] = encoded_crop(atlas, box)
        room_data = package.read(directory + 'Room_Builder_free_16x16.png')
        assets['agent-office-atlas-room.png'] = room_data
        with Image.open(BytesIO(room_data)) as room:
            assets['agent-office-floor.png'] = encoded_crop(room, (192, 208, 208, 224))
            for station, pair in ROOM_TILES.items():
                for name, (x, y) in zip(('floor','wall'), pair):
                    assets[f'agent-office-room-{station}-{name}.png'] = encoded_crop(room, (x, y, x+16, y+16))
        assets['agent-office-LimeZu-LICENSE.txt'] = package.read(BASE + 'LICENSE.txt')
    return assets


def rar_members(archive, size, digest, names):
    if archive.stat().st_size != size or sha256(archive.read_bytes()).hexdigest() != digest:
        raise ValueError('Unexpected archive contents: ' + archive.name)
    unrar = shutil.which('UnRAR') or Path(os.environ.get('ProgramFiles','C:/Program Files')) / 'WinRAR/UnRAR.exe'
    if not Path(unrar).is_file():
        raise ValueError('Install UnRAR to read the optional Pixel Plains archives.')
    return {name: subprocess.run([str(unrar), 'p', '-inul', '-p-', str(archive.resolve()), name],
                                 capture_output=True, check=True, timeout=10).stdout for name in names}


def extract_furniture(archive):
    """The optional PP Furniture package is loaded locally from an owner's copy."""
    folder = 'PPFurniturePackV1-FreeVer\\'
    image, credit = folder + 'PPFurniture Pack-FreeV.png', folder + 'ReadMe.txt'
    files = rar_members(archive, 23735, '3eb86258b4cfee28fc6c4286ba8a76fe31a627ce7372ded482f9554a71565432',
                        [image, credit])
    art = files[image]
    with Image.open(BytesIO(art)) as atlas:
        if atlas.size != (480,496):
            raise ValueError('Unexpected PP Furniture atlas dimensions.')
        return {
            'agent-office-atlas-furniture.png': art,
            'agent-office-room-browser-furniture.png': encoded_crop(atlas, (368,368,400,400)),
            'agent-office-room-archive-furniture.png': encoded_crop(atlas, (176,48,208,96)),
            'agent-office-PPFurniture-ReadMe.txt': files[credit],
        }


def extract_pp_atlases(archive, pack, size, digest, sheets):
    files = rar_members(archive, size, digest, [*sheets, 'ReadMe.txt'])
    assets = {'agent-office-' + pack + '-ReadMe.txt': files['ReadMe.txt']}
    for member, (key, dimensions) in sheets.items():
        data = files[member]
        with Image.open(BytesIO(data)) as image:
            if image.format != 'PNG' or image.size != dimensions:
                raise ValueError('Unexpected atlas: ' + member)
            image.verify()
        assets['agent-office-atlas-' + key + '.png'] = data
    return assets


def install(assets, profile, dry_run):
    profile = profile.resolve()
    tiles = profile / 'tilesets'
    if tiles.resolve().parent != profile:
        raise ValueError('The tilesets folder resolves outside the selected profile.')
    pending = []
    for name, data in assets.items():
        target = tiles / name
        if target.resolve() != target:
            raise ValueError('Refusing to replace a linked file: ' + name)
        if target.exists():
            if target.read_bytes() != data:
                raise ValueError('A different local file exists: ' + name)
            continue
        pending.append(name)
    if pending and not dry_run:
        tiles.mkdir(parents=True, exist_ok=True)
        # Publish complete files without overwriting another importer's work.
        # Re-running after an interruption completes any remaining files.
        with tempfile.TemporaryDirectory(prefix='.office-import-', dir=tiles) as staging:
            for name in pending:
                temp = Path(staging) / name
                temp.write_bytes(assets[name])
                try:
                    os.link(temp, tiles / name)
                except FileExistsError:
                    if (tiles / name).read_bytes() != assets[name]:
                        raise ValueError('File changed during import: ' + name)
    return pending


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--furniture', type=Path, help='Optional personal PPFurniturePackV1-FreeVer.rar')
    parser.add_argument('--pumpkins', type=Path, help='Optional personal PP Pumpkins Set Free.rar')
    parser.add_argument('--interiors', type=Path, help='Optional personal PP Interiors Pack Free Ver..rar')
    parser.add_argument('--pp-tool-permission', action='store_true',
                        help='Confirm separate author permission for game-making tool use of --pumpkins or --interiors.')
    default_profile = Path(os.getenv('LOCALAPPDATA', str(Path.home()))) / 'StoryForge' / 'User Data'
    parser.add_argument('--profile', type=Path, default=default_profile)
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    if (args.pumpkins or args.interiors) and not (args.pp_tool_permission or args.dry_run):
        parser.error('These PP pack licenses restrict inclusion in game-making tools. Use --dry-run to inspect; '
                     'for installation, confirm separate author permission with --pp-tool-permission.')
    skin = extract_skin(args.archive)
    if args.furniture:
        skin.update(extract_furniture(args.furniture))
    if args.pumpkins:
        skin.update(extract_pp_atlases(args.pumpkins, 'PPPumpkins', 14586,
            'ab28314603ddfa3dbaab408a679e2528dce4f2d8e334fd3e5571ed6d4b8a6650',
            {'Pumpkin set.png': ('pumpkins', (272, 32)), 'terrain all.png': ('soil', (1824, 768))}))
    if args.interiors:
        skin.update(extract_pp_atlases(args.interiors, 'PPInteriors', 7231,
            '57e3a9b091f0643dedaf165e6ea0fcbcb9e89a66b02e171ab8a61cd66172f88a',
            {'Wood set 1 free ver.png': ('wood', (544, 416))}))
    names = install(skin, args.profile, args.dry_run)
    print(('Would install' if args.dry_run else 'Installed'), len(names), 'files in', args.profile / 'tilesets')
