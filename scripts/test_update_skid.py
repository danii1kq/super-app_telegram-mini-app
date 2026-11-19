import importlib.util
import io
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('update_skid', Path(__file__).with_name('update_skid.py'))
skid = importlib.util.module_from_spec(spec)
spec.loader.exec_module(skid)


class ImportTest(unittest.TestCase):
    def test_failure_keeps_previous_store_timestamp_and_offers(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder)
            previous = {'stores': [{'id': 'magnum', 'updatedAt': '2026-11-01T12:00:00Z', 'status': 'ok'}],
                        'offers': [{'id': 'magnum-1', 'store': 'magnum', 'title': 'Молоко', 'section': 'dairy'}]}
            (output / 'catalog.json').write_text(json.dumps(previous), encoding='utf8')
            with patch.object(skid, 'OUTPUT', output), patch.object(skid, 'fetch', side_effect=OSError('offline')):
                skid.main()
            result = json.loads((output / 'catalog.json').read_text(encoding='utf8'))
            self.assertEqual(result['stores'][0]['updatedAt'], previous['stores'][0]['updatedAt'])
            self.assertEqual(result['stores'][0]['status'], 'unavailable')
            self.assertEqual(result['offers'], previous['offers'])
            self.assertFalse((output / 'catalog.json.tmp').exists())

    def test_prices_and_html_entities(self):
        self.assertEqual(skid.money('499.95'), 49995)
        self.assertIsNone(skid.money('0'))
        self.assertIsNone(skid.money(-50))
        parser = skid.Node()
        parser.feed('<a class="discount-card"><span>1&nbsp;499 ₸</span><img src="photo.webp"></a>')
        self.assertEqual(parser.find('discount-card')[0].content(), '1 499 ₸')
        with self.assertRaises(ValueError):
            skid.fetch('http://127.0.0.1/private')

    def test_sections_follow_product_not_flavour(self):
        for title, expected in [('Шоколад молочный', 'sweets'), ('Молоко шоколадное', 'dairy'),
                                ('Торт Птичье молоко', 'sweets'), ('Шампунь с шоколадом', 'care'),
                                ('Корм для кошек с говядиной', 'pets'), ('Паста зубная Colgate', 'care'), ('Что-то неизвестное', 'other')]:
            self.assertEqual(skid.section_for(title), expected, title)

    def test_redirect_revalidates_source(self):
        handler = skid.SourceRedirect()
        request = skid.Request('https://magnum.kz/catalog')
        allowed = handler.redirect_request(request, None, 302, '', {}, 'https://www.magnum.kz/catalog')
        self.assertEqual(allowed.full_url, 'https://www.magnum.kz/catalog')
        with self.assertRaises(ValueError):
            handler.redirect_request(request, None, 302, '', {}, 'https://other.example/catalog')
        with self.assertRaises(ValueError):
            skid.source_url('https://magnum.kz:444/catalog')
        guest = skid.Request('https://api.arzan.kz/discounts/', headers={'X-Guest-UUID': 'fixture'})
        with self.assertRaises(ValueError):
            handler.redirect_request(guest, None, 302, '', {}, 'https://magnum.kz/catalog')

    def test_image_cache_publishes_only_bounded_webp(self):
        from PIL import Image
        image = io.BytesIO()
        Image.new('RGB', (600, 300)).save(image, 'PNG')
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder)
            (output / 'images').mkdir()
            with patch.object(skid, 'OUTPUT', output), patch.object(skid, 'fetch', return_value=image.getvalue()):
                url = skid.cache_image('https://magnum.kz/test.png')
            with Image.open(output / url.removeprefix('/skid/')) as cached:
                self.assertEqual((cached.format, cached.size), ('WEBP', (480, 240)))
            with patch.object(skid, 'OUTPUT', output), patch.object(skid, 'fetch', return_value=b'invalid data'):
                self.assertIsNone(skid.cache_image('https://magnum.kz/unreadable.png'))
            self.assertEqual(len(list((output / 'images').iterdir())), 1)

    def test_changed_pdf_cannot_reuse_reviewed_prices(self):
        from skid_pdf import reviewed_offers
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaisesRegex(ValueError, 'needs OCR'):
                reviewed_offers(b'changed scan', Path(__file__).with_name('small_catalog_reviewed.json'), Path(folder))

    def test_arzan_uses_same_store_prices_and_ignores_stale_or_unavailable_rows(self):
        from skid_arzan import product_offers
        now = datetime(2026, 11, 18, 12, tzinfo=timezone.utc)
        store = {'chain_id': 42, 'city_id': 1, 'in_stock': True, 'is_promo': True,
                 'price': 299, 'regular_price': 359, 'updated_at': now.isoformat()}
        product = {'uuid': '63cec405-137a-4fdf-a282-dc21225704ad', 'title': 'Йогурт', 'is_active': True,
                   'old_price': 9999, 'stores': [store, {**store, 'price': 1, 'city_id': 2},
                       {**store, 'price': 2, 'in_stock': False},
                       {**store, 'price': 3, 'updated_at': (now-timedelta(hours=49)).isoformat()},
                       {**store, 'price': 4, 'is_promo': False}, {**store, 'price': 310}]}
        rows = product_offers(product, now, skid.money, skid.text)
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]['price'], rows[0]['oldPrice']), (29900, 35900))
        self.assertEqual(rows[0]['store'], 'small')
        self.assertTrue(rows[0]['priceFrom'])
        self.assertIsNone(rows[0]['endsAt'])
        self.assertEqual(product_offers({**product, 'is_age_restricted': True}, now, skid.money, skid.text), [])
        self.assertEqual(product_offers({**product, 'stores': [{**store, 'regular_price': 299}]}, now, skid.money, skid.text), [])

    def test_arzan_source_failure_preserves_its_own_products_and_timestamp(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder)
            old = {'stores': [{'id': 'arbuz', 'name': 'Arbuz', 'updatedAt': '2026-11-01T12:00:00Z'}],
                   'offers': [{'id': 'arzan-1', 'store': 'arbuz', 'source': 'arzan', 'title': 'Молоко', 'section': 'dairy',
                               'verifiedAt': '2026-11-01T11:00:00Z'}]}
            (output/'catalog.json').write_text(json.dumps(old), encoding='utf8')
            with patch.object(skid, 'OUTPUT', output), patch.object(skid, 'fetch', side_effect=OSError('offline')):
                skid.main()
            data = json.loads((output/'catalog.json').read_text(encoding='utf8'))
            self.assertEqual(data['offers'], old['offers'])
            self.assertEqual(data['stores'][-1]['updatedAt'], old['stores'][0]['updatedAt'])
            self.assertEqual(data['stores'][-1]['status'], 'unavailable')

    def test_busy_windows_reader_does_not_publish_partial_json(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder)
            replace = skid.os.replace
            attempts = []
            def busy_once(source, destination):
                attempts.append(source)
                if len(attempts) == 1:
                    raise PermissionError('reader still closing')
                return replace(source, destination)
            with patch.object(skid, 'OUTPUT', output), patch.object(skid, 'fetch', side_effect=OSError('offline')), \
                 patch.object(skid.os, 'replace', side_effect=busy_once), patch.object(skid.time, 'sleep'):
                skid.main()
            self.assertEqual(len(attempts), 2)
            self.assertEqual(json.loads((output/'catalog.json').read_text(encoding='utf8'))['version'], 1)
            self.assertFalse((output/'catalog.json.tmp').exists())

    def test_unit_prices_keep_volume_and_mass_separate_and_reject_ambiguous_packs(self):
        from skid_units import unit_price, arzan_unit_price
        self.assertEqual(unit_price('Молоко 750 мл', 60000), {'price': 80000, 'unit': 'l'})
        self.assertEqual(unit_price('Кофе 250г', 150000), {'price': 600000, 'unit': 'kg'})
        self.assertEqual(unit_price('Сок 2x0,5 л', 100000), {'price': 100000, 'unit': 'l'})
        self.assertIsNone(unit_price('Шампунь 1+1 250 мл', 150000))
        self.assertIsNone(unit_price('Набор 100 г + 200 мл', 150000))
        self.assertEqual(arzan_unit_price({'measure_unit_kind': 'g'}, {'price_per_unit': 0.875}), {'price': 87500, 'unit': 'kg'})

    def test_basket_quotes_include_regular_prices_but_never_other_city_or_stale_stock(self):
        from skid_arzan import product_quotes
        now = datetime(2026, 11, 18, 12, tzinfo=timezone.utc)
        store = {'chain_id': 42, 'city_id': 1, 'in_stock': True, 'is_promo': False, 'price': 299, 'updated_at': now.isoformat()}
        product = {'uuid': '63cec405-137a-4fdf-a282-dc21225704ad', 'is_active': True, 'stores': [store, {**store, 'price': 350}, {**store, 'city_id': 2, 'price': 1}, {**store, 'in_stock': False, 'price': 2}]}
        self.assertEqual(product_quotes(product, now, skid.money), [{'productKey': 'arzan:63cec405-137a-4fdf-a282-dc21225704ad', 'store': 'small', 'price': 29900, 'verifiedAt': now.isoformat(), 'channel': 'online'}])


if __name__ == '__main__':
    unittest.main()
