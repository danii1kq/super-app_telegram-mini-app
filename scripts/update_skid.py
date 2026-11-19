"""Refresh official Almaty offers: python scripts/update_skid.py.

No credentials. Pillow is required to cache new photos as WebP.
SMALL's scanned PDF uses reviewed OCR rows bound to its SHA-256.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
import hashlib
from html import unescape
from html.parser import HTMLParser
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from skid_units import unit_price
from urllib.parse import urljoin, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

OUTPUT = Path(__file__).resolve().parents[1] / 'web/public/skid'
ALLOWED = {'magnum.kz', 'www.magnum.kz', 'small.kz', 'minio.skiftrade.kz', 'galmart.kz', 'www.toimart.kz',
           'api.arzan.kz', 'arzan.kz', 'arbuz.kz', 'catalog-cdn.detmir.st', 'avatars.mds.yandex.net',
           's3-pic.e-magnum.kz', 'mobile.adk.kz', 'lavka.object.pscloud.io', 'imageproxy.wolt.com',
           'ecotabys.kz', 'cdn.metro-group.com', 'wolt-menu-images-cdn.wolt.com', 'img.fix-price.kz'}
USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 SruSkid/1.0'
NOW = datetime.now(timezone.utc).isoformat(timespec='seconds')
TODAY = datetime.now(timezone(timedelta(hours=5))).date().isoformat()
SECTIONS = json.loads((Path(__file__).resolve().parents[1] / 'backend/internal/apps/skid/sections.json').read_text(encoding='utf8'))


def section_for(title):
    normalized = text(title).casefold().replace('ё', 'е')
    matches = [(normalized.index(word), -len(word), order, section['id']) for order, section in enumerate(SECTIONS)
               for keyword in section['keywords'] if (word := keyword.casefold().replace('ё', 'е')) in normalized]
    return min(matches)[3] if matches else 'other'


def source_url(url):
    parsed = urlparse(url)
    if (parsed.scheme != 'https' or parsed.hostname not in ALLOWED or parsed.port not in (None, 443)
            or parsed.username is not None or '\\' in parsed.netloc):
        raise ValueError('Unexpected source URL')
    return parsed


class SourceRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if source_url(newurl).netloc != urlparse(req.full_url).netloc and req.has_header('X-guest-uuid'):
            raise ValueError('Unexpected Arzan session redirect')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = build_opener(SourceRedirect())


def fetch(url, headers=None, max_bytes=20_000_000):
    source_url(url)
    req = Request(url, headers={'User-Agent': USER_AGENT, **(headers or {})})
    with OPENER.open(req, timeout=25) as response:
        body = response.read(max_bytes + 1)
    if len(body) > max_bytes:
        raise ValueError('Source response too large')
    return body


def get_json(url, headers=None):
    return json.loads(fetch(url, headers))


def text(raw):
    return re.sub(r'\s+', ' ', unescape(re.sub(r'<[^>]*>', ' ', raw or '')).replace(chr(0x2014), '-')).strip()


def money(raw):
    if raw is None or raw == '':
        return None
    value = float(raw)
    return round(value * 100) if 0 < value < 100_000_000 else None


def date(raw):
    return datetime.strptime(raw[:10], '%Y-%m-%d').date().isoformat() if raw else None


class Node(HTMLParser):
    def __init__(self, tag='root', attrs=()):
        super().__init__(convert_charrefs=True)
        self.tag, self.attrs, self.children, self.parts = tag, dict(attrs), [], []
        self.stack = [self]

    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag not in {'img', 'source', 'meta', 'link', 'input', 'br', 'hr', 'area', 'embed', 'wbr'}:
            self.stack.append(node)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        for node in self.stack:
            node.parts.append(data)

    def walk(self):
        yield self
        for node in self.children:
            yield from node.walk()

    def find(self, cls):
        return [node for node in self.walk() if cls in node.attrs.get('class', '').split()]

    def content(self):
        return text(' '.join(self.parts))


def html(url):
    root = Node()
    root.feed(fetch(url).decode('utf8'))
    return root


def magnum():
    rows = get_json('https://magnum.kz:1337/api/new-product?city=almaty&cunt=500&locale=ru')
    if not isinstance(rows, list) or not rows:
        raise ValueError('Magnum catalogue schema changed')
    offers = []
    for row in rows:
        end, start = date(row.get('action_end')), date(row.get('action_start'))
        if end and end < TODAY or start and start > TODAY:
            continue
        bonus, price, old = money(row.get('bonuses')), money(row.get('final_price')), money(row.get('start_price'))
        if price is None and bonus is None:
            continue
        campaign = row.get('discount_type') or {}
        condition = text(campaign.get('conditions', ''))
        if row.get('mom_club'):
            condition = 'MUM Club. ' + condition
        if row.get('club'):
            condition = 'Magnum Club. ' + condition
        offers.append({'id': f"magnum-{row['id']}", 'store': 'magnum', 'title': text(row['name']),
                       'kind': 'bonus' if bonus else 'discount', 'price': None if bonus else price,
                       'oldPrice': old if price and old and old > price and not bonus else None,
                       'bonus': bonus, 'category': campaign.get('label', ''), 'condition': condition,
                       'startsAt': start, 'endsAt': end,
                       'sourceUrl': f"https://magnum.kz/products/{row['id']}?city=almaty",
                       'image': urljoin('https://magnum.kz:1337', row['image']) if row.get('image') else None})
    return {'catalogUrl': 'https://magnum.kz/catalog?city=almaty', 'offers': offers}


GAL_HEADERS = {'City': '1', 'Accept-Language': 'ru', 'App-Version': '2.2.0'}


def galmart():
    home = get_json('https://galmart.kz/api/v2/catalog/homepage/', GAL_HEADERS)['data']
    offers = []
    for promo in home['special_offers']:
        end, start = date(promo.get('end_date')), date(promo.get('start_date'))
        if end and end < TODAY or start and start > TODAY:
            continue
        data = get_json(f"https://galmart.kz/api/v2/catalog/specials/{promo['id']}/?page=1&limit=100", GAL_HEADERS)['data']
        condition = text(data.get('text') or data.get('text_html'))
        common = {'store': 'galmart', 'category': '', 'bonus': None, 'condition': condition, 'startsAt': start, 'endsAt': end}
        offers.append({**common, 'id': f"galmart-promo-{promo['id']}", 'title': text(promo['title']),
                       'kind': 'promotion', 'price': None, 'oldPrice': None,
                       'sourceUrl': f"https://galmart.kz/specials/{promo['id']}", 'image': promo.get('image')})
        for group in data.get('goods_list', []):
            for good in group.get('goods', []):
                price, old = money(good.get('price')), money(good.get('old_price'))
                if not price or not old or old <= price:
                    continue
                offers.append({**common, 'id': f"galmart-{promo['id']}-{good['id']}", 'title': text(good['title']),
                               'kind': 'discount', 'price': price, 'oldPrice': old,
                               'sourceUrl': f"https://galmart.kz/product/{good['id']}", 'image': (good.get('photos') or [None])[0]})
    return {'catalogUrl': 'https://galmart.kz/', 'offers': offers}


def toimart():
    catalog = html('https://www.toimart.kz/catalogs')
    cards = catalog.find('catalog-card')
    if not cards:
        raise ValueError('Toimart catalogue schema changed')
    card = cards[0]
    period = card.find('catalog-card__description')[0].content()
    match = re.fullmatch(r'(\d{2})\.(\d{2})\s*[-–]\s*(\d{2})\.(\d{2})', period)
    pdf = card.find('catalog-card__download')[0].attrs['href']
    year = re.search(r'/catalogs/(\d{4})-', pdf)
    if not match or not year:
        raise ValueError('Unknown Toimart catalogue period')
    d1, m1, d2, m2 = map(int, match.groups())
    start = datetime(int(year[1]), m1, d1).date().isoformat()
    end = datetime(int(year[1]) + (m2 < m1), m2, d2).date().isoformat()
    link = card.find('catalog-card__link')[0].attrs['href']
    result = {'catalogUrl': urljoin('https://www.toimart.kz', pdf), 'catalogStartsAt': start, 'catalogEndsAt': end, 'offers': []}
    if end < TODAY or start > TODAY:
        return result
    for product in html('https://www.toimart.kz/').find('discount-card'):
        if urljoin('https://www.toimart.kz', product.attrs.get('href', '')) != link:
            continue
        title = ' '.join(product.find(cls)[0].content() for cls in ['discount-card__title', 'discount-card__description'])
        price, old = [money(re.sub(r'[^\d.]', '', product.find(cls)[0].content())) for cls in ['discount-card__price', 'discount-card__old-price']]
        if not price or not old or old <= price:
            continue
        image = product.find('discount-card__img')[0]
        result['offers'].append({'id': 'toimart-' + hashlib.sha256(title.encode()).hexdigest()[:12], 'store': 'toimart',
                                 'title': title, 'kind': 'discount', 'category': '', 'condition': '', 'price': price, 'oldPrice': old,
                                 'bonus': None, 'startsAt': start, 'endsAt': end, 'sourceUrl': link,
                                 'image': urljoin('https://www.toimart.kz', image.attrs.get('data-src') or image.attrs['src'])})
    return result


def small():
    from skid_pdf import reviewed_offers
    manifest_path = Path(__file__).with_name('small_catalog_reviewed.json')
    manifest = json.loads(manifest_path.read_text(encoding='utf8'))
    source = manifest['sourceUrl']
    try:
        page = html('https://small.kz/ru/almaty')
        urls = [n.attrs.get('href', '') for n in page.walk() if n.tag == 'a' and '/catalog-pdf/' in n.attrs.get('href', '')]
        if urls:
            source = urljoin('https://small.kz', urls[0])
    except Exception as error:
        print(f'SMALL index unavailable; checking the last verified PDF: {error}', file=sys.stderr)
    # A changed file cannot silently reuse prices reviewed for an older scan.
    return reviewed_offers(fetch(source), manifest_path, OUTPUT)


def cache_image(url):
    if not url:
        return None
    if re.fullmatch(r'/skid/images/[a-f0-9]+\.(webp|png|jpe?g)', url):
        return url if (OUTPUT / url.removeprefix('/skid/')).is_file() else None
    temp = None
    try:
        if url.startswith('http:'):
            url = 'https:' + url.removeprefix('http:')
        url = url.replace('%w', '480').replace('%h', '480')
        source_url(url)
        key = hashlib.sha256(url.encode()).hexdigest()[:20]
        path = OUTPUT / 'images' / (key + '.webp')
        if path.is_file():
            return '/skid/images/' + path.name
        from PIL import Image, ImageOps
        body = fetch(url, max_bytes=5_000_000)
        with Image.open(io.BytesIO(body), formats=['JPEG', 'PNG', 'WEBP', 'GIF']) as source:
            if source.width * source.height > 12_000_000:
                raise ValueError('Image exceeds pixel limit')
            image = ImageOps.exif_transpose(source)
            image.thumbnail((480, 480))
            image = image.convert('RGBA') if 'A' in image.getbands() else image.convert('RGB')
            with tempfile.NamedTemporaryFile(dir=path.parent, prefix='.', suffix='.tmp', delete=False) as out:
                temp = Path(out.name)
                image.save(out, 'WEBP', quality=80, method=4)
        temp.chmod(0o644)
        os.replace(temp, path)
        return '/skid/images/' + path.name
    except Exception as error:
        print(f'Image unavailable: {type(error).__name__}', file=sys.stderr)
        return None
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / 'images').mkdir(exist_ok=True)
    old = json.loads((OUTPUT / 'catalog.json').read_text(encoding='utf8')) if (OUTPUT / 'catalog.json').exists() else {'stores': [], 'offers': []}
    stores, offers, quotes = [], [], []
    successful = 0
    names = {'magnum': 'Magnum', 'small': 'SMALL', 'toimart': 'Toimart', 'galmart': 'Galmart'}
    urls = {'magnum': 'https://magnum.kz/catalog?city=almaty', 'small': 'https://small.kz/ru/almaty', 'toimart': 'https://www.toimart.kz/catalogs', 'galmart': 'https://galmart.kz/'}
    for store, loader in [('magnum', magnum), ('small', small), ('toimart', toimart), ('galmart', galmart)]:
        previous = next((s for s in old['stores'] if s['id'] == store), {})
        try:
            imported = loader()
            rows = imported.pop('offers')
            with ThreadPoolExecutor(max_workers=6) as pool:
                images = list(pool.map(cache_image, [row.get('image') for row in rows]))
            for row, image in zip(rows, images):
                row['image'] = image
                row['verifiedAt'] = NOW
            stores.append({'id': store, 'name': names[store], 'url': urls[store], 'channel': 'online' if store == 'galmart' else 'store',
                           **imported, 'updatedAt': NOW, 'status': 'ok'})
            offers.extend(rows)
            successful += 1
            print(f'{names[store]}: {len(rows)} offers', flush=True)
        except Exception as error:
            print(f'{names[store]}: preserved previous snapshot ({error})', file=sys.stderr)
            stores.append({'id': store, 'name': names[store], 'url': urls[store], 'catalogUrl': urls[store], 'channel': 'store', **previous, 'status': 'unavailable'})
            offers.extend(o for o in old['offers'] if o['store'] == store and o.get('source') != 'arzan')
    try:
        from skid_arzan import load
        imported = load(get_json, money, text)
        rows = imported['offers']
        with ThreadPoolExecutor(max_workers=6) as pool:
            images = list(pool.map(cache_image, [row.get('image') for row in rows]))
        for row, image in zip(rows, images):
            row['image'] = image
        offers.extend(rows)
        quotes = imported['quotes']
        stores.extend(store for store in imported['stores'] if not any(current['id'] == store['id'] for current in stores))
        successful += 1
        print(f'Arzan: {len(rows)} offers inside SruSkid', flush=True)
    except Exception as error:
        print(f'Arzan: preserved previous snapshot ({error})', file=sys.stderr)
        offers.extend(row for row in old['offers'] if row.get('source') == 'arzan')
        quotes = old.get('quotes', [])
        stores.extend({**store, 'status': 'unavailable'} for store in old['stores'] if not any(current['id'] == store['id'] for current in stores))
    for offer in offers:
        offer['section'] = section_for(offer['title'])
        if offer.get('source') != 'arzan':
            normalized = unit_price(offer['title'], offer.get('price'))
            if normalized:
                offer['unitPrice'] = normalized
            else:
                offer.pop('unitPrice', None)
    payload = {'version': 1, 'city': 'almaty', 'generatedAt': NOW, 'stores': stores, 'offers': offers, 'quotes': quotes}
    temporary = OUTPUT / 'catalog.json.tmp'
    temporary.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    for attempt in range(6):
        try:
            os.replace(temporary, OUTPUT / 'catalog.json')
            break
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(0.1 * (attempt + 1))
    return successful > 0


if __name__ == '__main__':
    sys.exit(0 if main() else 1)
