import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { useSession } from '@/app/session';
import { useI18n } from '@/shared/i18n';
import { AppHeader, Icon, Screen } from '@/shared/ui';
import { STORIES, STORY_ROOT, STORY_SIMULATION, storyQuery } from './stories';
import { StoryChat } from './StoryChat';
import './story.css';

function StoryPicker() {
  const { lang, t } = useI18n();
  const { me } = useSession();
  const navigate = useNavigate();
  const saves = useQueries({ queries: STORIES.map(story => storyQuery(story, lang, me?.id ?? '')) });

  return (
    <Screen header={<AppHeader title="SruStory" leadingIcon="book" onBack={() => navigate('/apps/game')} />}>
      <section className="story-picker" aria-labelledby="story-picker-title">
        <h2 id="story-picker-title">{t('storyChoose')}</h2>
        <p className="story-picker-intro">{t('storyIntro')}</p>
        {STORY_SIMULATION ? (
          <p className="story-picker-simulation">
            <span className="story-simulation-badge">{t('storySimulationTitle')}</span>
            <span>{t('storySimulationHint')}</span>
          </p>
        ) : null}
        <div className="story-library">
          {STORIES.map((story, index) => (
            <Link key={story.id} to={`${STORY_ROOT}/${story.id}`} className="story-cover" data-world={story.id}>
              <span className="story-cover-art" />
              <div className="story-cover-text">
                <span className="story-genre"><Icon name={story.icon} size={15} />{t(story.genre)}</span>
                <h3>{t(story.title)}</h3>
                <p>{t(story.description)}</p>
              </div>
              <div className="story-cover-footer">
                <span>{t(saves[index]?.data?.version ? 'storyContinue' : 'storyStart')}</span>
                <Icon name="arrow_forward" size={19} />
              </div>
            </Link>
          ))}
        </div>
      </section>
    </Screen>
  );
}

function StoryRoute() {
  const { storyId } = useParams();
  const story = STORIES.find(option => option.id === storyId);
  return story ? <StoryChat key={story.id} story={story} /> : <Navigate to={STORY_ROOT} replace />;
}

export default function StoryRoutes() {
  return (
    <Routes>
      <Route index element={<StoryPicker />} />
      <Route path=":storyId" element={<StoryRoute />} />
      <Route path="*" element={<Navigate to={STORY_ROOT} replace />} />
    </Routes>
  );
}
