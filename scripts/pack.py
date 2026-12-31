"""Rebuild the three standalone skill archives with the Python standard library."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
output = root / 'docs' / 'downloads'
output.mkdir(exist_ok=True)
manifest = []
for name in ['kerfine-order-check', 'kerfine-split', 'kerfine-work-brief']:
    path = output / (name + '.zip')
    source = root / 'skills' / name
    files = ['LICENSE', 'SKILL.md', 'example.json', 'scripts/run.mjs', 'scripts/run.test.mjs']
    with ZipFile(path, 'w') as archive:
        for f in files:
            assert (source / f).resolve().is_relative_to(source)
            info = ZipInfo(name + '/' + f, (2026, 12, 31, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (0o100755 if f == 'scripts/run.mjs' else 0o100644) << 16
            archive.writestr(info, (source / f).read_bytes(), compress_type=ZIP_DEFLATED)
    with ZipFile(path) as archive:
        assert archive.namelist() == [name + '/' + f for f in files]
        for f in files:
            assert archive.read(name + '/' + f) == (source / f).read_bytes()
    manifest.append(sha256(path.read_bytes()).hexdigest() + '  ' + path.name + '\n')
(output / 'SHA256SUMS').write_text(''.join(manifest), encoding='utf-8')
