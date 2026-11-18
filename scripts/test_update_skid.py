import importlib.util
import json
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

    def test_changed_pdf_cannot_reuse_reviewed_prices(self):
        from skid_pdf import reviewed_offers
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaisesRegex(ValueError, 'needs OCR'):
                reviewed_offers(b'changed scan', Path(__file__).with_name('small_catalog_reviewed.json'), Path(folder))


if __name__ == '__main__':
    unittest.main()
