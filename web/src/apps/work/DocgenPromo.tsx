import { useNavigate } from 'react-router-dom';
import { useT } from '@/shared/i18n';
import { Card, Icon } from '@/shared/ui';

/**
 * The Docgen block.
 *
 * Docgen writes essays, labs, presentations and coursework. It does not draw a
 * CAD part, so the block only appears where the product actually fits, and it
 * never promises instant delivery: the real terms are on the Docgen screen.
 */
export function DocgenPromo({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const navigate = useNavigate();

  return (
    <Card className={compact ? 'gap-2 p-3' : 'gap-3 p-4'}>
      <div className="flex items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <Icon name="description" size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body-strong text-ink">{t('workDocgenTitle')}</p>
          <p className="text-caption text-ink-2">{t('workDocgenHint')}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => navigate('/apps/doc')}
        className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent-soft px-3 text-body-strong text-accent"
      >
        <Icon name="arrow_forward" size={18} />
        {t('workDocgenOpen')}
      </button>
    </Card>
  );
}

/**
 * The contextual offer inside a task that Docgen can produce.
 *
 * The link carries the product and the topic through sessionStorage on the same
 * origin, never in the query string: a topic can name a person or a university.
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
    navigate('/apps/doc');  };

  return (
    <Card className="gap-2 p-3">
      <p className="text-body-strong text-ink">{t('workDocgenOfferTitle')}</p>
      <p className="text-caption text-ink-2">{t('workDocgenOfferHint')}</p>
      <button
        type="button"
        onClick={open}
        className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent-soft px-3 text-body-strong text-accent"
      >
        <Icon name="auto_awesome" size={18} />
        {t('workDocgenCreate')}
      </button>
    </Card>
  );
}
