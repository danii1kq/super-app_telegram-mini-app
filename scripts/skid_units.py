"""Conservative package-price normalization for the printed quantity."""
import math
import re


def unit_price(title, price):
    if not price or re.search(r'\b\d+\s*(?:\+|по)\s*\d+\b|\b(?:набор|комплект)\b|\d+\s*шт\b', title, re.I):
        return None
    found = list(re.finditer(r'(?:(\d+)\s*[xх×*]\s*)?(\d+(?:[.,]\d+)?)\s*(кг|мл|гр|kg|ml|г|л|g|l)\b', title, re.I))
    if len(found) != 1:
        return None
    match = found[0]
    quantity = int(match[1] or 1) * float(match[2].replace(',', '.'))
    unit = match[3].casefold()
    volume = unit in {'мл', 'л', 'ml', 'l'}
    quantity *= 1 if unit in {'кг', 'kg', 'л', 'l'} else 0.001
    if quantity <= 0:
        return None
    amount = round(price / quantity)
    return {'price': amount, 'unit': 'l' if volume else 'kg'} if 0 < amount < 10_000_000_000 else None


def arzan_unit_price(product, row):
    kind = product.get('measure_unit_kind')
    value = row.get('price_per_unit')
    if kind not in {'g', 'ml'} or isinstance(value, bool):
        return None
    try:
        value = float(value)
        amount = round(value * 100_000)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(value) or not 0 < amount < 10_000_000_000:
        return None
    return {'price': amount, 'unit': 'kg' if kind == 'g' else 'l'}
