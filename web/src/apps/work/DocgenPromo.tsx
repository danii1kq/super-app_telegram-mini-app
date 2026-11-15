import { useNavigate } from 'react-router-dom';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';

/**
 * The Docgen line.
 *
 * One row, one button: a person scrolling a board of tasks does not need a
 * poster, and a big block pushed the actual listings off the first screen. The
 * row keeps the promise honest: Docgen prepares documents, so it appears where
 * that is true and never claims instant delivery.
 */
export function DocgenPromo() {
  const t = useT();
  const navigate = useNavigate();

  return (
    <div className="flex min-h-14 items-center gap-2 rounded-[14px] bg-surface px-3 py-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
        <Icon name="description" size={19} />
      </span>
      <p className="min-w-0 flex-1 text-caption text-ink">{t('workDocgenLine')}</p>
      <button
        type="button"
        onClick={() => navigate('/apps/doc')}
        className="flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-accent-soft px-3 text-caption font-semibold text-accent"
      >
        {t('workDocgenOpenShort')}
      </button>
    </div>
  );
}

/**
 * The contextual offer inside a task Docgen can produce.
 *
 * It replaces the general line rather than adding a second block, and the link
 * carries the product and the topic through sessionStorage on the same origin:
 * a topic can name a person or a university, so it never goes in a query string.
 */
export function DocgenOffer({ product, topic }: { product: 'essay' | 'lab' | 'presentation' | 'other'; topic: string }) {
  const t = useT();
  const navigate = useNavigate();

  const open = () => {
    try {
      sessionStorage.setItem('docgen:draft', JSON.stringify({
        product,
        topic,
        source: 'sruwork',
        createdAt: Date.now(),
      }));
    } catch {
      // A blocked storage must not block the link: Docgen opens without a draft.
    }
    navigate('/apps/doc');
  };

  return (
    <div className="flex min-h-14 items-center gap-2 rounded-[14px] bg-surface px-3 py-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
        <Icon name="auto_awesome" size={19} />
      </span>
      <p className="min-w-0 flex-1 text-caption text-ink">{t('workDocgenOfferLine')}</p>
      <button
        type="button"
        onClick={open}
        className="flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-accent-soft px-3 text-caption font-semibold text-accent"
      >
        {t('workDocgenCreateShort')}
      </button>
    </div>
  );
}