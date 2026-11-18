"""Read Arzan's public Almaty discounts as store-specific product offers."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from uuid import UUID
from skid_units import arzan_unit_price

BASE = 'https://api.arzan.kz/api/'
CHAINS = {
    10: ('arbuz', 'Arbuz'), 28: ('astore', 'A-Store'), 31: ('carefood', 'Carefood'),
    37: ('ryadom', 'Choco Рядом'), 27: ('fixprice', 'Fix Price'), 43: ('galmart', 'Galmart'),
    12: ('magnumgo', 'MagnumGO'), 33: ('metro', 'METRO'), 42: ('small', 'SMALL'),
    23: ('toimart', 'Toimart'), 29: ('detmir', 'Детский Мир'), 32: ('lavka', 'Яндекс Лавка'),
}


def recent(value, now):
    try:
        stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
        return -timedelta(minutes=5) <= now - stamp <= timedelta(hours=48)
    except (ValueError, TypeError, AttributeError):
        return False


def product_offers(product, now, money, clean):
    if product.get('is_age_restricted') or not product.get('is_active'):
        return []
    identity = str(UUID(product['uuid']))
    title = clean(product['title'])
    if not title:
        return []
    selected = {}
    for row in product.get('stores', []):
        chain = row.get('chain_id')
        if chain not in CHAINS or row.get('city_id') != 1 or row.get('in_stock') is not True or row.get('hidden') or row.get('is_promo') is not True:
            continue
        if not recent(row.get('updated_at'), now):
            continue
        price, regular = money(row.get('price')), money(row.get('regular_price'))
        # Never use a different store's maximum price as a crossed-out price.
        if price is None or regular is None or regular <= price:
            continue
        old = selected.get(chain)
        if old is None or (price, -datetime.fromisoformat(row['updated_at']).timestamp()) < (money(old['price']), -datetime.fromisoformat(old['updated_at']).timestamp()):
            selected[chain] = row
    return [{
        'id': f'arzan-{identity}-{chain}', 'store': CHAINS[chain][0], 'title': title,
        'kind': 'discount', 'price': money(row['price']), 'oldPrice': money(row['regular_price']),
        'bonus': None, 'category': ' '.join(product.get('canonical_categories') or product.get('categories') or []),
        'condition': 'Цена зависит от магазина и адреса доставки. Указана минимальная доступная цена сети по данным Arzan.',
        'startsAt': None, 'endsAt': None, 'image': product.get('image_url') or row.get('ext_product_image'),
        'sourceUrl': f'https://arzan.kz/ru/almaty/p/{identity}', 'source': 'arzan',
        'channel': 'online', 'priceFrom': True, 'verifiedAt': row['updated_at'],
        'productKey': 'arzan:' + identity, 'unitPrice': arzan_unit_price(product, row),
    } for chain, row in selected.items()]


def product_quotes(product, now, money):
    if product.get('is_age_restricted') or not product.get('is_active'):
        return []
    identity = str(UUID(product['uuid']))
    quotes = {}
    for row in product.get('stores', []):
        chain = row.get('chain_id')
        if chain not in CHAINS or row.get('city_id') != 1 or row.get('in_stock') is not True or row.get('hidden') or not recent(row.get('updated_at'), now):
            continue
        price = money(row.get('price'))
        if price is None:
            continue
        if chain not in quotes or price < quotes[chain]['price']:
            quotes[chain] = {'productKey': 'arzan:' + identity, 'store': CHAINS[chain][0], 'price': price, 'verifiedAt': row['updated_at'], 'channel': 'online'}
    return list(quotes.values())


def load(get_json, money, clean, now=None):
    now = now or datetime.now(timezone.utc)
    cities = get_json(BASE + 'cities/')['cities']
    if not any(row.get('id') == 1 and row.get('slug') == 'almaty' for row in cities):
        raise ValueError('Arzan city mapping changed')
    # The same anonymous session flow as the public website; no account tokens.
    session = get_json(BASE + 'session/init/')
    guest = str(UUID(session['guest_uuid']))
    headers = {'X-Guest-UUID': guest, 'X-Platform': 'web', 'Accept': 'application/json'}
    first = get_json(BASE + 'discounts/?city_id=1&page=1', headers)
    if not isinstance(first.get('results'), list) or not isinstance(first.get('total_pages'), int):
        raise ValueError('Arzan catalogue schema changed')
    # shortcut: import at most ten public pages per refresh; paginate further if the feed grows.
    count = min(first['total_pages'], 10)
    def page(number):
        response = get_json(BASE + f'discounts/?city_id=1&page={number}', headers)
        if not isinstance(response.get('results'), list):
            raise ValueError('Invalid Arzan page')
        return response['results']
    products = first['results'][:]
    with ThreadPoolExecutor(max_workers=3) as pool:
        for rows in pool.map(page, range(2, count + 1)):
            products.extend(rows)
    offers = {}
    quotes = {}
    for product in products:
        for offer in product_offers(product, now, money, clean):
            offers[offer['id']] = offer
        for quote in product_quotes(product, now, money):
            quotes[(quote['productKey'], quote['store'])] = quote
    if not offers:
        raise ValueError('No verified Arzan discounts')
    stamp = now.isoformat(timespec='seconds')
    stores = [{'id': key, 'name': name, 'url': 'https://arzan.kz/ru/almaty', 'catalogUrl': 'https://arzan.kz/ru/almaty',
               'channel': 'online', 'updatedAt': stamp, 'status': 'ok'} for key, name in CHAINS.values()
              if any(offer['store'] == key for offer in offers.values()) or any(quote['store'] == key for quote in quotes.values())]
    return {'stores': stores, 'offers': list(offers.values()), 'quotes': list(quotes.values())}
