"""Refresh locally served fonts and the icon subset from the current source."""
import pathlib
import re
import urllib.request

folder = pathlib.Path(__file__).resolve().parent
root = folder.parent.parent
agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': agent})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


codepoints = fetch('https://raw.githubusercontent.com/google/material-design-icons/master/variablefont/MaterialSymbolsOutlined%5BFILL,GRAD,opsz,wght%5D.codepoints').decode()
known = {line.split()[0] for line in codepoints.splitlines() if line.strip()}
words = set()
for source in [root / 'web/src', root / 'services/docgen/miniapp/src', root / 'backend/internal/apps']:
    for path in source.rglob('*'):
        if path.suffix in {'.ts', '.tsx', '.go'} and not path.name.endswith(('.test.ts', '_test.go')):
            words.update(re.findall(r'''['"]([a-z][a-z0-9_]+)['"]''', path.read_text(encoding='utf-8')))
icons = sorted(words & known)
assert len(icons) > 40, 'Icon scan unexpectedly empty'
icon_css = fetch('https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0..1,0&icon_names=' + ','.join(icons) + '&display=block').decode()
inter_css = fetch('https://fonts.googleapis.com/css2?family=Inter:wght@400..700&display=swap').decode()
faces = []
total = 0


def local_face(css, name):
    global total
    match = re.search(r'url\((https://fonts\.gstatic\.com/[^)]+)\)', css)
    assert match, name
    data = fetch(match.group(1))
    assert data[:4] == b'wOF2', 'Expected WOFF2 font'
    (folder / name).write_bytes(data)
    total += len(data)
    return css.replace(match.group(1), './fonts/' + name)


for match in re.finditer(r'/\* ([^*]+) \*/\s*(@font-face\s*\{[^}]+\})', inter_css):
    subset, face = match.groups()
    if subset in {'cyrillic', 'cyrillic-ext', 'latin', 'latin-ext'}:
        faces.append(local_face(face, 'inter-' + subset + '.woff2'))
assert len(faces) == 4, 'Missing RU/KK/EN font coverage'
face = re.search(r'@font-face\s*\{[^}]+\}', icon_css)
assert face
faces.append(local_face(face.group(), 'material-symbols.woff2'))
(folder / 'icons.txt').write_text('\n'.join(icons) + '\n', encoding='utf-8')
(folder.parent / 'fonts.css').write_text('/* shortcut: icons cover current source; rerun shared/fonts/refresh.py when adding icons. */\n' + '\n'.join(faces) + '\n', encoding='utf-8')
for filename, url in [('Inter-OFL.txt', 'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/OFL.txt'), ('Material-Symbols-LICENSE.txt', 'https://raw.githubusercontent.com/google/material-design-icons/master/LICENSE')]:
    text = fetch(url).decode()
    (folder / filename).write_text('\n'.join(line.rstrip() for line in text.splitlines()) + '\n', encoding='utf-8')
print(f'Updated {len(icons)} icons and RU/KK/EN fonts: {total:,} bytes total')
