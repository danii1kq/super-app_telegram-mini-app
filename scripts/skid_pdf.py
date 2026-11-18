"""Import visually reviewed PDF rows only when the source file still matches."""
import hashlib
import io
import json
from pathlib import Path


def reviewed_offers(body: bytes, manifest_path: Path, output: Path):
    # shortcut: new scanned issues need a reviewed manifest; automate when OCR prices are reliable.
    manifest = json.loads(manifest_path.read_text(encoding='utf8'))
    digest = hashlib.sha256(body).hexdigest()
    if digest != manifest['sha256']:
        raise ValueError('New PDF needs OCR and price review before publishing')
    import pymupdf
    from PIL import Image
    document = pymupdf.open(stream=body, filetype='pdf')
    offers = []
    try:
        for row in manifest['items']:
            page_number = row['page']
            if not isinstance(page_number, int) or not 1 <= page_number <= len(document):
                raise ValueError('Invalid PDF page')
            x, y, w, h = row['box']
            if not (0 <= x < 1 and 0 <= y < 1 and 0 < w <= 1 - x and 0 < h <= 1 - y):
                raise ValueError('Invalid PDF crop')
            for key in ['price', 'oldPrice']:
                value = row.get(key)
                if value is not None and (type(value) is not int or not 0 < value < 10_000_000_000):
                    raise ValueError('Invalid reviewed PDF price')
            page = document[page_number - 1]
            bounds = page.rect
            clip = pymupdf.Rect(x * bounds.width, y * bounds.height, (x + w) * bounds.width, (y + h) * bounds.height)
            filename = hashlib.sha256((digest + str(page_number) + json.dumps(row['box'])).encode()).hexdigest()[:20] + '.webp'
            target = output / 'images' / filename
            if not target.exists():
                pixmap = page.get_pixmap(matrix=pymupdf.Matrix(2, 2), clip=clip, alpha=False)
                image = Image.open(io.BytesIO(pixmap.tobytes('png')))
                image.thumbnail((480, 480))
                image.save(target, 'WEBP', quality=82, method=4)
            offers.append({'id': f"small-{digest[:12]}-{page_number}-{row['slot']}", 'store': 'small', 'title': row['title'],
                           'kind': 'discount' if row.get('price') else 'promotion', 'price': row.get('price'), 'oldPrice': row.get('oldPrice'),
                           'bonus': None, 'category': '', 'condition': row.get('condition', ''),
                           'startsAt': row.get('startsAt', manifest.get('startsAt')), 'endsAt': row.get('endsAt', manifest.get('endsAt')),
                           'sourceUrl': manifest['sourceUrl'] + f'#page={page_number}', 'image': '/skid/images/' + filename})
    finally:
        document.close()
    return {'catalogUrl': manifest['sourceUrl'], 'catalogStartsAt': manifest.get('startsAt'), 'catalogEndsAt': manifest.get('endsAt'), 'offers': offers}
