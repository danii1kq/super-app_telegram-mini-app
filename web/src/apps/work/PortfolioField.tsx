import { useState } from 'react';
import { Link } from 'react-router-dom';
import { needsRules, useSession } from '@/app/session';
import { useArtPages } from '@/apps/art/api';
import type { Post } from '@/apps/art/model';
import { useI18n } from '@/shared/i18n';
import { Card, Icon, SecondaryButton } from '@/shared/ui';
import type { WorkPortfolio } from './api';

export const portfolioLabels = {
  ru: {
    label: 'Пример работы', add: 'Добавить из SruArt', gallery: 'Моя галерея', post: 'Выбрать работу',
    selectedPost: 'Работа из SruArt', remove: 'Убрать пример', empty: 'Здесь появятся ваши опубликованные работы',
    unavailable: 'Пример недоступен. Уберите его или выберите другой.',
    rules: 'Открыть SruArt и принять правила', viewPost: 'Смотреть пример в SruArt', viewGallery: 'Смотреть галерею в SruArt',
  },
  kk: {
    label: 'Жұмыс үлгісі', add: 'SruArt-тан қосу', gallery: 'Менің галереям', post: 'Жұмысты таңдау',
    selectedPost: 'SruArt-тағы жұмыс', remove: 'Үлгіні алып тастау', empty: 'Жарияланған жұмыстарыңыз осы жерде көрінеді',
    unavailable: 'Үлгі қолжетімсіз. Оны алып тастаңыз немесе басқасын таңдаңыз.',
    rules: 'SruArt-ты ашып, ережелерді қабылдау', viewPost: 'SruArt-та үлгіні көру', viewGallery: 'SruArt-та галереяны көру',
  },
  en: {
    label: 'Portfolio example', add: 'Add from SruArt', gallery: 'My gallery', post: 'Choose a work',
    selectedPost: 'SruArt work', remove: 'Remove example', empty: 'Your published works will appear here',
    unavailable: 'This example is unavailable. Remove it or choose another.',
    rules: 'Open SruArt and accept the rules', viewPost: 'View example in SruArt', viewGallery: 'View gallery in SruArt',
  },
};

export function PortfolioField({ value, onChange }: { value?: WorkPortfolio; onChange: (value?: WorkPortfolio) => void }) {
  const { lang, t } = useI18n();
  const { me } = useSession();
  const copy = portfolioLabels[lang];
  const [open, setOpen] = useState(false);
  const [showWorks, setShowWorks] = useState(false);
  const select = (portfolio: WorkPortfolio) => {
    onChange(portfolio);
    setOpen(false);
    setShowWorks(false);
  };
  return (
    <Card className="gap-2 p-3">
      <h2 className="text-body-strong text-ink">{copy.label}</h2>
      {value && <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3">
        <span className="text-body-secondary text-ink-2">{value.kind === 'gallery' ? copy.gallery : copy.selectedPost}</span>
        <button type="button" className="min-h-11 rounded-lg px-2 text-body-secondary text-ink-2 hover:text-danger"
          onClick={() => onChange()}>{copy.remove}</button>
      </div>}
      <button type="button" className="flex min-h-11 items-center gap-2 self-start rounded-lg px-2 text-body-secondary-strong text-accent"
        aria-expanded={open} aria-controls={open ? 'work-portfolio-options' : undefined} onClick={() => setOpen(current => !current)}>
        <Icon name="palette" size={19} />{open ? t('close') : copy.add}
      </button>
      {open && <div className="grid gap-2" id="work-portfolio-options">
        {needsRules(me, 'art') ? <Link to="/apps/art" className="flex min-h-11 items-center rounded-lg px-2 text-body-secondary-strong text-accent">
          {copy.rules}
        </Link> : me && <>
          <div className="flex flex-wrap gap-2">
            <SecondaryButton onClick={() => select({ kind: 'gallery' })}>{copy.gallery}</SecondaryButton>
            <SecondaryButton onClick={() => setShowWorks(current => !current)}>{copy.post}</SecondaryButton>
          </div>
          {showWorks && <PortfolioWorks owner={me.id} onSelect={post_id => select({ kind: 'post', post_id })} />}
        </>}
      </div>}
    </Card>
  );
}

function PortfolioWorks({ owner, onSelect }: { owner: string; onSelect: (id: string) => void }) {
  const { lang, t } = useI18n();
  const query = useArtPages<Post>(`/feed?author=${encodeURIComponent(owner)}`);
  const posts = query.data?.pages.flatMap(page => page.items.filter(item => item.author.id === owner && !item.nsfw));
  return <>
    {query.isPending ? <p role="status" className="px-2 text-caption text-ink-2">{t('artLoading')}</p> : null}
    {query.isError ? <SecondaryButton onClick={() => void query.refetch()}>{t('retry')}</SecondaryButton> : null}
    {posts?.length ? <ul className="grid max-h-56 gap-1 overflow-y-auto">
      {posts.map(post => <li key={post.id}>
        <button type="button" className="flex min-h-11 w-full items-center rounded-lg bg-neutral-soft/60 px-3 py-1 text-start text-body-secondary text-ink"
          onClick={() => onSelect(post.id)}>
          <span className="truncate">{post.title || t('artUntitled')}</span>
        </button>
      </li>)}
    </ul> : query.isSuccess && !query.hasNextPage
      ? <p className="px-2 text-caption text-ink-2">{portfolioLabels[lang].empty}</p> : null}
    {query.hasNextPage && <SecondaryButton disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
      {t('artMore')}
    </SecondaryButton>}
  </>;
}
