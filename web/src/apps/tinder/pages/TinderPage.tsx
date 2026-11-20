import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  useBotAccess,
  useDeletePhoto,
  useDeactivateProfile,
  useLike,
  usePass,
  useRemovePass,
  useSaveProfile,
  useSetBotAccess,
  useTinderDeck,
  useTinderMatches,
  useTinderProfile,
  useUploadPhoto,
  type TinderCard,
} from '../api';
import { CardPhoto } from '../components';
import { requestBotWriteAccess, setClosingConfirmation } from '@/shared/telegram/sdk';
import {
  AppHeader,
  Avatar,
  Banner,
  Card,
  Chip,
  EmptyState,
  FieldError,
  Icon,
  PrimaryButton,
  Screen,
  Skeleton,
  Switch,
} from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useSession } from '@/app/session';
import { ApiError } from '@/shared/api/client';
import { useT } from '@/shared/i18n';

/** The gender options. An empty value means "not specified". */
const GENDERS = [
  { value: 'male', label: 'tinderMale' },
  { value: 'female', label: 'tinderFemale' },
  { value: 'other', label: 'tinderOther' },
] as const;

const SEEKING = GENDERS;

/** SruTinder: a profile, a deck, a like, a match, a chat. */
export function TinderPage() {
  const t = useT();
  const navigate = useNavigate();
  const feedback = useFeedback();
  const { me } = useSession();
  const enabled = Boolean(me);
  const [offset, setOffset] = useState(0);
  const profile = useTinderProfile(enabled);
  const deck = useTinderDeck(enabled, offset);
  const matches = useTinderMatches(enabled);
  const botAccess = useBotAccess(enabled);
  const setBotAccess = useSetBotAccess();
  const saveProfile = useSaveProfile();
  const like = useLike();
  const pass = usePass();
  const removePass = useRemovePass();
  const uploadPhoto = useUploadPhoto();
  const deletePhoto = useDeletePhoto();
  const deactivate = useDeactivateProfile();

  const [editing, setEditing] = useState(false);
  const [bio, setBio] = useState('');
  const [university, setUniversity] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('');
  const [seeking, setSeeking] = useState<string[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [lastPass, setLastPass] = useState<TinderCard | null>(null);
  const dirty = useRef(false);

  const own = profile.data?.profile ?? null;
  const likesMe = profile.data?.likes_me ?? 0;
  const cards = deck.data ?? [];
  const card = cards[0];
  const access = botAccess.data;

  useEffect(() => {
    setClosingConfirmation(editing && dirty.current);
    return () => setClosingConfirmation(false);
  }, [editing]);

  const startEditing = () => {
    setBio(own?.bio ?? '');
    setUniversity(own?.university ?? '');
    setAge(own?.age ? String(own.age) : '');
    setGender(own?.gender ?? '');
    setSeeking(own?.seeking ?? []);
    setPhotoFile(null);
    setFieldErrors({});
    dirty.current = false;
    setEditing(true);
  };

  const closeEditing = () => {
    setEditing(false);
    dirty.current = false;
    setClosingConfirmation(false);
  };

  const toggleSeeking = (value: string) => {
    dirty.current = true;
    setSeeking((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
    );
  };

  const submitProfile = () => {
    setFieldErrors({});
    saveProfile.mutate(
      {
        bio: bio.trim(),
        university: university.trim(),
        gender,
        seeking,
        age: Number(age) || 0,
        photo_url: own?.photo_url ?? '',
        active: true,
      },
      {
        onSuccess: () => {
          if (photoFile) {
            uploadPhoto.mutate(photoFile, {
              onSuccess: () => { setPhotoFile(null); closeEditing(); feedback(t('tinderSaved')); },
              onError: () => feedback(t('tinderPhotoFailed'), 'error'),
            });
          } else {
            closeEditing();
            feedback(t('tinderSaved'));
          }
        },
        onError: (error) => {
          if (error instanceof ApiError && error.fields) setFieldErrors(error.fields);
          feedback(t('tinderSaveFailed'), 'error');
        },
      },
    );
  };

  const sendLike = (target: TinderCard) => {
    like.mutate(target.user_id, {
      onSuccess: (result) => { if (result.matched) feedback(t('tinderMatch')); },
      onError: () => feedback(t('error'), 'error'),
    });
  };

  const sendPass = (target: TinderCard) => {
    setLastPass(target);
    pass.mutate(target.user_id, { onError: () => feedback(t('error'), 'error') });
  };

  const undoPass = () => {
    if (!lastPass) return;
    removePass.mutate(lastPass.user_id, {
      onSuccess: () => setLastPass(null),
      onError: () => feedback(t('error'), 'error'),
    });
  };

  const toggleBot = async (key: 'like' | 'match') => {
    if (!access) return;
    if (!access.opt_in) {
      const allowed = await requestBotWriteAccess();
      if (!allowed) { feedback(t('tinderBotAccessDeclined'), 'error'); return; }
    }
    setBotAccess.mutate({ [key]: !access[key] }, { onError: () => feedback(t('error'), 'error') });
  };

  const onBack = () => {
    if (editing) { closeEditing(); return; }
    navigate('/apps');
  };

  return (
    <Screen header={<AppHeader title="SruTinder" onBack={onBack} leadingIcon="favorite" />}>
      {profile.isError ? (
        <Banner tone="danger" icon="error" title={t('profileUnavailable')} action={<button type="button" onClick={() => void profile.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} />
      ) : null}

      {!own && !editing && !profile.isLoading && !profile.isError ? (
        <Card className="mt-2 p-4">
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <Icon name="favorite" size={40} className="text-accent" />
            <span className="text-body-strong text-ink">{t('tinderNoProfile')}</span>
            <span className="text-body-secondary text-ink-2">{t('tinderNoProfileHint')}</span>
            <PrimaryButton onClick={startEditing}>{t('tinderCreate')}</PrimaryButton>
          </div>
        </Card>
      ) : null}

      {profile.isLoading ? <Card className="mt-2 p-4"><Skeleton className="h-40 w-full" /></Card> : null}

      {own && !own.active && !editing ? (
        <Banner tone="info" icon="info" title={t('tinderProfileHidden')} action={<button type="button" onClick={startEditing} className="min-h-11 font-semibold">{t('tinderEditProfile')}</button>} />
      ) : null}

      {editing ? (
        <Card className="mt-2 p-3">
          <div className="flex flex-col gap-2">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-neutral-soft/60 px-3 py-3 text-body-lg text-ink-2">
              <Icon name="photo_camera" size={20} />
              {photoFile ? photoFile.name : t('tinderChoosePhoto')}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => { dirty.current = true; setPhotoFile(event.target.files?.[0] ?? null); }}
              />
            </label>
            {own?.has_photo ? (
              <div className="flex items-center gap-2">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg"><CardPhoto userId={own.user_id} name={me?.public_name ?? ''} height="h-20" /></div>
                <button type="button" onClick={() => { dirty.current = true; void deletePhoto.mutateAsync().then(() => feedback(t('saved'))).catch(() => feedback(t('error'), 'error')); }} className="min-h-11 text-caption text-danger">{t('tinderRemovePhoto')}</button>
              </div>
            ) : null}
            <textarea
              value={bio}
              onChange={(event) => { dirty.current = true; setBio(event.target.value); }}
              placeholder={t('tinderBio')}
              rows={3}
              maxLength={500}
              className="w-full resize-none rounded-lg bg-neutral-soft/60 px-3 py-2 text-body-lg text-ink outline-none placeholder:text-hint"
            />
            <FieldError>{fieldErrors.bio}</FieldError>
            <div className="pt-1 text-caption text-ink-2">{t('tinderGender')}</div>
            <div className="flex flex-wrap gap-1.5">
              {GENDERS.map((option) => (
                <button key={option.value} type="button" onClick={() => { dirty.current = true; setGender(gender === option.value ? '' : option.value); }}
                  className={gender === option.value ? 'h-9 rounded-full bg-accent-soft px-4 text-caption font-semibold text-accent' : 'h-9 rounded-full bg-neutral-soft px-4 text-caption text-ink-2'}>
                  {t(option.label)}
                </button>
              ))}
            </div>
            <FieldError>{fieldErrors.gender}</FieldError>
            <div className="pt-1 text-caption text-ink-2">{t('tinderSeeking')}</div>
            <div className="flex flex-wrap gap-1.5">
              {SEEKING.map((option) => (
                <button key={option.value} type="button" onClick={() => toggleSeeking(option.value)}
                  className={seeking.includes(option.value) ? 'h-9 rounded-full bg-accent-soft px-4 text-caption font-semibold text-accent' : 'h-9 rounded-full bg-neutral-soft px-4 text-caption text-ink-2'}>
                  {t(option.label)}
                </button>
              ))}
            </div>
            <div className="text-caption text-hint">{t('tinderSeekingHint')}</div>
            <div className="flex gap-2">
              <div className="flex-1">
                <input value={university} onChange={(event) => { dirty.current = true; setUniversity(event.target.value); }} maxLength={80}
                  placeholder={t('tinderUniversity')} className="w-full rounded-lg bg-neutral-soft/60 px-3 py-2 text-body-lg text-ink outline-none placeholder:text-hint" />
                <FieldError>{fieldErrors.university}</FieldError>
              </div>
              <input value={age} onChange={(event) => { dirty.current = true; setAge(event.target.value.replace(/\D/g, '').slice(0, 3)); }}
                placeholder={t('tinderAge')} inputMode="numeric" className="w-20 rounded-lg bg-neutral-soft/60 px-3 py-2 text-body-lg text-ink outline-none placeholder:text-hint" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-3">
            <button type="button" onClick={closeEditing} className="text-body-secondary text-ink-2">{t('cancel')}</button>
            <div className="flex gap-2">
              {own?.active ? (
                <button type="button" disabled={deactivate.isPending} onClick={() => void deactivate.mutateAsync().then(() => { closeEditing(); feedback(t('saved')); }).catch(() => feedback(t('error'), 'error'))} className="min-h-11 rounded-xl bg-neutral-soft px-3 text-caption text-ink-2">{t('tinderHideProfile')}</button>
              ) : null}
              <PrimaryButton onClick={submitProfile} disabled={saveProfile.isPending || uploadPhoto.isPending} progress={saveProfile.isPending || uploadPhoto.isPending}>{t('save')}</PrimaryButton>
            </div>
          </div>
        </Card>
      ) : null}

      {own && !editing ? (
        <div className="flex flex-col gap-2 pt-3">
          {access ? (
            <Card className="gap-1 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-secondary text-ink">{t('tinderNotifyLikes')}</span>
                <Switch checked={access.like} label={t('tinderNotifyLikes')} onChange={() => void toggleBot('like')} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-secondary text-ink">{t('tinderNotifyMatches')}</span>
                <Switch checked={access.match} label={t('tinderNotifyMatches')} onChange={() => void toggleBot('match')} />
              </div>
            </Card>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => navigate('/apps/tinder/likes')} className="flex min-h-11 items-center gap-1.5 rounded-xl bg-accent-soft px-3 text-caption font-semibold text-accent">
              <Icon name="favorite" size={17} />{t('tinderWhoLikedMe')}{likesMe > 0 ? ` · ${likesMe}` : ''}
            </button>
            <button type="button" onClick={() => navigate('/apps/tinder/matches')} className="flex min-h-11 items-center gap-1.5 rounded-xl bg-accent-soft px-3 text-caption font-semibold text-accent">
              <Icon name="groups" size={17} />{t('tinderMatches')}{matches.data?.length ? ` · ${matches.data.length}` : ''}
            </button>
            <button type="button" onClick={startEditing} className="min-h-11 px-2 text-caption text-accent">{t('tinderEditProfile')}</button>
          </div>
        </div>
      ) : null}

      {own && own.active && !editing ? (
        <div className="pt-3">
          {deck.isLoading ? <Skeleton className="h-96 w-full" /> : null}
          {deck.isError ? (
            <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void deck.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>}>{t('retryConnection')}</Banner>
          ) : null}
          {deck.data && cards.length === 0 ? (
            <EmptyState icon="favorite" title={t('tinderDeckEmpty')} text={t('tinderDeckEmptyHint')} />
          ) : null}
          {card ? <DeckCard card={card} onLike={() => sendLike(card)} onPass={() => sendPass(card)} onOpen={() => navigate(`/apps/tinder/u/${card.user_id}`)} busy={like.isPending || pass.isPending} /> : null}
          {lastPass ? (
            <button type="button" onClick={undoPass} disabled={removePass.isPending} className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-neutral-soft text-body-strong text-ink-2">
              <Icon name="undo" size={18} />{t('tinderUndo')}
            </button>
          ) : null}
          {cards.length > 0 && cards.length >= 20 ? (
            <button type="button" onClick={() => setOffset((value) => value + 20)} className="mt-2 min-h-11 w-full rounded-xl bg-surface text-body-secondary text-accent">{t('tinderLoadMore')}</button>
          ) : null}
          <div className="pt-2 text-center text-caption text-ink-2">{t('tinderLeft')} {cards.length}</div>
        </div>
      ) : null}
    </Screen>
  );
}

/** One swipeable deck card. Buttons stay as the accessible fallback. */
function DeckCard({ card, onLike, onPass, onOpen, busy }: {
  card: TinderCard;
  onLike: () => void;
  onPass: () => void;
  onOpen: () => void;
  busy: boolean;
}) {
  const t = useT();
  const [drag, setDrag] = useState(0);
  const startX = useRef<number | null>(null);
  const reduceMotion = useRef(false);
  useEffect(() => {
    reduceMotion.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const decide = (direction: 'left' | 'right') => {
    if (direction === 'right') onLike(); else onPass();
    setDrag(0);
  };

  return (
    <div
      style={{ transform: `translateX(${drag}px) rotate(${drag / 40}deg)`, transition: reduceMotion.current ? 'none' : 'transform 180ms ease-out', touchAction: 'pan-y' }}
      onPointerDown={(event) => { startX.current = event.clientX; }}
      onPointerMove={(event) => { if (startX.current !== null) setDrag(event.clientX - startX.current); }}
      onPointerUp={() => { const value = drag; startX.current = null; if (Math.abs(value) > 90) decide(value > 0 ? 'right' : 'left'); else setDrag(0); }}
      onPointerCancel={() => { startX.current = null; setDrag(0); }}>
      <Card className="overflow-hidden p-0">
      <button type="button" onClick={onOpen} className="block w-full text-left">
        {card.has_photo ? <CardPhoto userId={card.user_id} name={card.name} version={card.photo_version} /> : card.photo_url ? <img src={card.photo_url} alt={card.name} className="h-72 w-full object-cover" /> : (
          <div className="flex h-72 w-full items-center justify-center bg-neutral-soft"><Avatar name={card.name} size={96} /></div>
        )}
        <div className="p-4">
          <div className="flex items-center gap-2">
            <span className="text-title-3 text-ink">{card.name}</span>
            {card.age ? <span className="text-body-lg text-ink-2">{card.age}</span> : null}
            {card.likes_you ? <Chip tone="success" icon="favorite">{t('tinderLikesYou')}</Chip> : null}
          </div>
          {card.university ? <div className="pt-1 text-caption text-ink-2">{card.university}</div> : null}
          {card.bio ? <p className="whitespace-pre-wrap pt-2 text-body-lg text-ink">{card.bio}</p> : null}
        </div>
      </button>
      <div className="flex items-center gap-2 px-4 pb-4">
        <button type="button" disabled={busy} onClick={onPass} className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-neutral-soft text-body-secondary-strong text-ink-2"><Icon name="close" size={20} />{t('tinderPass')}</button>
        <button type="button" disabled={busy} onClick={onLike} className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-btn text-body-secondary-strong text-btn-text"><Icon name="favorite" size={20} />{t('tinderLike')}</button>
      </div>
      </Card>
    </div>
  );
}
