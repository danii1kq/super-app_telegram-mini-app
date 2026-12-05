import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { type PulseStatus, usePulseFeed } from '../api';
import { useCreateStatus } from '../mutations';
import { PulseCard } from './PulseCard';
import { PulseMeetingForm } from './PulseMeetingForm';
import { PulseMeetingLink } from './PulseMeetingPage';
import { ScheduleMeetingForm } from './ScheduleMeetingForm';
import { AppHeader, Avatar, Banner, Card, EmptyState, Icon, PrimaryButton, Screen, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useSession } from '@/app/session';
import { type Person, usePeople } from '@/core/social/api';
import { useI18n } from '@/shared/i18n';
import { useNow } from '@/shared/useNow';
import { meetingCopy } from '../meetingCopy';
import { timeVoteCopy } from '../timeVoteCopy';
import { emptySlot, TimeSlotEditor, type SlotDraft } from './TimeSlotEditor';
import { scheduledMeetingInput } from '../time';
import { useTabMemory } from '@/app/tabMemory';
import { ApiError, getSessionGeneration, isCurrentSession } from '@/shared/api/client';
import { formatDateTime, formatTime } from '@/shared/i18n/date';

const DURATIONS = [30, 60, 120] as const;

export function PulseHomePage() {
  const { lang, t } = useI18n();
  const copy = meetingCopy[lang];
  const voteCopy = timeVoteCopy[lang];
  const navigate = useNavigate();
  const location = useLocation();
  const memory = useTabMemory();
  const feedback = useFeedback();
  const { status } = useSession();
  const ready = status === 'ready';
  const feed = usePulseFeed(ready);
  const createStatus = useCreateStatus();
  const [pickedSlots, setPickedSlots] = useState(() => location.state?.fromMeetingFinder === true ? memory?.meetingSlots : undefined);
  const [composing, setComposing] = useState(Boolean(pickedSlots));
  const [text, setText] = useState('');
  const [minutes, setMinutes] = useState<number>(60);
  const [audience, setAudience] = useState<Person[]>([]);
  const [search, setSearch] = useState('');
  const [withTimes, setWithTimes] = useState(Boolean(pickedSlots));
  const [slotDrafts, setSlotDrafts] = useState<SlotDraft[]>(() => [emptySlot(2), emptySlot(4)]);
  const now = useNow();
  const [meeting, setMeeting] = useState<PulseStatus | null>(null);
  const [scheduling, setScheduling] = useState<PulseStatus | null>(null);
  const submitting = useRef(false);
  const [checking, setChecking] = useState(false);
  const [uncertain, setUncertain] = useState<{ text: string; expiresAt: string }>();
  const titleLimit = pickedSlots ? 200 : 280;
  const people = usePeople(ready && composing, search.trim());
  const active = feed.data?.statuses.filter((item) => Date.parse(item.expires_at) > now &&
    (!item.closed_at || item.mine && Boolean(item.time_slots?.length)));
  const timeSlots = pickedSlots ?? (withTimes ? slotDrafts.map(slot => scheduledMeetingInput('Pulse', slot.start, slot.end)) : []);
  const earliest = pickedSlots ? Math.min(...pickedSlots.map(slot => Date.parse(slot.starts_at))) : Infinity;
  const deadline = Math.min(now + minutes * 60_000, earliest);
  const validTimeSlots = !withTimes || timeSlots.length >= 2 && timeSlots.length <= 3 && timeSlots.every(Boolean) &&
    new Set(timeSlots.map(slot => slot?.starts_at)).size === timeSlots.length && earliest > now + 60_000;
  const meetings = feed.data?.meetings?.filter((item) => Date.parse(item.ends_at) > now) ?? [];

  const toggleAudience = (person: Person) => {
    setAudience((current) => current.some((item) => item.id === person.id)
      ? current.filter((item) => item.id !== person.id) : current.length < 100 ? [...current, person] : current);
  };

  const closeForm = () => {
    if (memory) memory.meetingSlots = undefined;
    setPickedSlots(undefined);
    setUncertain(undefined);
    setComposing(false);
  };
  const finish = () => {
    closeForm();
    setText(''); setAudience([]); setSearch(''); setWithTimes(false);
    setSlotDrafts([emptySlot(2), emptySlot(4)]);
    feedback(t('pulsePublished'));
  };
  const cancel = () => {
    if (submitting.current || checking) return;
    if (pickedSlots) {
      closeForm();
      navigate('/calendar', { replace: true });
    } else setComposing(false);
  };

  const checkPublication = async (attempt: NonNullable<typeof uncertain>) => {
    const generation = getSessionGeneration();
    setChecking(true);
    try {
      const result = await feed.refetch();
      if (!isCurrentSession(generation)) return;
      if (result.isError) return;
      const found = result.data?.statuses.some(item => item.mine && item.text === attempt.text &&
        Date.parse(item.expires_at) === Math.floor(Date.parse(attempt.expiresAt) / 1000) * 1000 &&
        item.time_slots?.length === pickedSlots?.length && pickedSlots?.every(slot => item.time_slots?.some(saved =>
          Date.parse(saved.starts_at) === Date.parse(slot.starts_at) && Date.parse(saved.ends_at) === Date.parse(slot.ends_at))));
      if (found) finish();
      else setUncertain(undefined);
    } finally {
      if (isCurrentSession(generation)) setChecking(false);
    }
  };
  const submit = () => {
    const value = text.trim();
    const now = Date.now();
    const expires = Math.min(now + minutes * 60_000, earliest);
    if (!value || !ready || audience.length === 0 || submitting.current || !validTimeSlots || expires <= now + 60_000 || uncertain || checking) return;
    submitting.current = true;
    const expiresAt = new Date(expires).toISOString();
    createStatus.mutate({
      text: value,
      expiresAt,
      audience: audience.map((person) => person.id),
      timeSlots: withTimes ? timeSlots.map(slot => ({ starts_at: slot!.starts_at, ends_at: slot!.ends_at })) : undefined,
    }, {
      onSuccess: finish,
      onError: error => {
        feedback(t('pulseFailed'), 'error');
        if (pickedSlots && (!(error instanceof ApiError) || error.status >= 500)) {
          const attempt = { text: value, expiresAt };
          setUncertain(attempt);
          void checkPublication(attempt);
        }
      },
      onSettled: () => { submitting.current = false; },
    });
  };

  if (meeting) {
    return <Screen header={<AppHeader title="SruDay" onBack={() => setMeeting(null)} leadingIcon="event" />}>
      <Card className="mt-2 p-4"><PulseMeetingForm key={meeting.id} status={meeting} onClose={() => setMeeting(null)} /></Card>
    </Screen>;
  }
  if (scheduling) {
    return <Screen header={<AppHeader title={copy.schedule} onBack={() => setScheduling(null)} leadingIcon="event" />} reading>
      <div className="pt-3"><ScheduleMeetingForm key={scheduling.id} status={scheduling} onClose={() => setScheduling(null)}
        onCreated={id => { setScheduling(null); navigate(`/apps/pulse/meetings/${id}`); }} /></div>
    </Screen>;
  }

  return (
    <Screen header={<AppHeader title="SruPulse" onBack={() => composing ? cancel() : navigate('/apps')} leadingIcon="bolt" trailing={
      <button type="button" aria-label={t('refresh')} disabled={!ready || feed.isFetching} onClick={() => void feed.refetch()}
        className="flex size-11 items-center justify-center text-accent disabled:opacity-50"><Icon name="refresh" size={22} /></button>
    } />}>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')} /></div> : null}
      {composing ? (
        <Card className="mt-2 gap-3 p-3">
          <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder={t(pickedSlots ? 'pulseCalendarTitle' : 'pulsePlaceholder')}
            aria-label={t(pickedSlots ? 'pulseCalendarTitle' : 'pulsePlaceholder')} rows={3} maxLength={titleLimit} disabled={createStatus.isPending || checking}
            className="w-full resize-y rounded-xl bg-neutral-soft/60 p-3 text-body-lg text-ink outline-none focus:ring-2 focus:ring-accent placeholder:text-hint disabled:opacity-50" />
          <div className="flex flex-wrap gap-2">
            {DURATIONS.map((duration) => <button key={duration} type="button" aria-pressed={minutes === duration} disabled={createStatus.isPending}
              onClick={() => setMinutes(duration)} className={`min-h-11 rounded-full px-3 text-caption ${minutes === duration ? 'bg-accent-soft font-semibold text-accent' : 'bg-neutral-soft text-ink-2'}`}>
              {duration} {t('minutesShort')}
            </button>)}
          </div>
          {pickedSlots ? <>
            <ul className="grid gap-1 text-body-secondary">{pickedSlots.map(slot => <li key={slot.starts_at}>
              {formatDateTime(slot.starts_at, lang)}–{formatTime(slot.ends_at, lang)}
            </li>)}</ul>
            <p className="text-caption text-ink-2">{t('pulseMeetingVotingEnds')} · {formatDateTime(new Date(deadline), lang)}</p>
            <button type="button" onClick={cancel} disabled={createStatus.isPending || checking} className="min-h-11 self-start text-accent">{t('pulseOpenCalendar')}</button>
          </> : <>
          <button type="button" role="switch" aria-checked={withTimes} disabled={createStatus.isPending}
            onClick={() => setWithTimes(value => !value)} className="flex min-h-11 items-center gap-2 text-left text-body-secondary-strong text-accent disabled:opacity-50">
            <Icon name={withTimes ? 'check_box' : 'check_box_outline_blank'} size={22} />{voteCopy.propose}
          </button>
          {withTimes && <TimeSlotEditor slots={slotDrafts} onChange={setSlotDrafts} disabled={createStatus.isPending} />}
          </>}
          {withTimes && !validTimeSlots && <p role="alert" className="text-caption text-danger">{voteCopy.invalidSlots}</p>}
          <p className="text-caption text-ink-2">{t('pulseAudienceHint')}</p>
          <span className="text-body-secondary-strong text-ink">{t('pulseRecipientsSelected')}: {audience.length}/100</span>
          {audience.length ? <div className="flex flex-wrap gap-2">{audience.map((person) =>
            <button key={person.id} type="button" aria-label={`${t('delete')}: ${person.public_name}`} disabled={createStatus.isPending}
              onClick={() => toggleAudience(person)} className="flex min-h-11 max-w-full items-center gap-1 rounded-full bg-accent-soft px-3 text-caption text-accent">
              <span className="min-w-0 break-words">{person.public_name}</span><Icon name="close" size={16} />
            </button>)}</div> : <p className="text-caption text-ink-2">{t('pulseChooseAudience')}</p>}
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('peopleSearch')} aria-label={t('peopleSearch')}
            disabled={createStatus.isPending} className="h-11 w-full min-w-0 rounded-xl bg-neutral-soft/60 px-3 text-body-lg text-ink outline-none focus:ring-2 focus:ring-accent placeholder:text-hint" />
          {people.isLoading ? <Skeleton className="h-14 w-full" /> : null}
          {people.isError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void people.refetch()} className="min-h-11">{t('retry')}</button>} /> : null}
          <div className="max-h-60 overflow-y-auto">
            {people.data?.map((person) => {
              const picked = audience.some((item) => item.id === person.id);
              return <button key={person.id} type="button" role="checkbox" aria-checked={picked} disabled={createStatus.isPending || (!picked && audience.length >= 100)}
                onClick={() => toggleAudience(person)} className="flex min-h-14 w-full items-center gap-2 px-1 text-left disabled:opacity-50">
                <Avatar name={person.public_name} size={32} /><span className="min-w-0 flex-1 break-words text-body-secondary text-ink">{person.public_name}</span>
                <Icon name={picked ? 'check_box' : 'check_box_outline_blank'} size={22} className="shrink-0 text-accent" />
              </button>;
            })}
          </div>
          {people.data?.length === 0 ? <p className="text-caption text-ink-2">{t('peopleEmpty')}</p> : null}
          <div className="flex items-center justify-between gap-2">
            <button type="button" disabled={createStatus.isPending || checking} onClick={cancel} className="min-h-11 px-2 text-body-secondary text-ink-2 disabled:opacity-50">{t('cancel')}</button>
            <span className="text-caption tabular-nums text-ink-2">{text.length}/{titleLimit}</span>
            <PrimaryButton onClick={submit} disabled={!text.trim() || !audience.length || !ready || !validTimeSlots || Boolean(uncertain)}
              progress={createStatus.isPending || checking}>{t('send')}</PrimaryButton>
          </div>
          {uncertain && <Banner tone="warning" icon="sync" title={t('pulseMeetingCheck')}
            action={<button type="button" disabled={checking} onClick={() => void checkPublication(uncertain)}>{t('retry')}</button>} />}
        </Card>
      ) : (
        <button type="button" disabled={!ready} onClick={() => setComposing(true)} className="mt-2 flex min-h-14 w-full items-center gap-2 rounded-[14px] bg-surface px-4 py-3 text-left text-body-lg text-hint disabled:opacity-50">
          <Icon name="bolt" size={22} className="text-accent" />{t('pulseFree')}
        </button>
      )}
      <div className="flex flex-col gap-3 pt-3">
        {feed.isLoading ? <Skeleton className="h-28 w-full" /> : null}
        {feed.isError ? <Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void feed.refetch()} className="min-h-11">{t('retry')}</button>}>{t('retryConnection')}</Banner> : null}
        {meetings.length > 0 && <section aria-labelledby="pulse-meetings">
          <h2 id="pulse-meetings" className="px-1 pb-2 text-body-strong text-ink">{copy.meetings}</h2>
          <Card className="divide-y divide-line px-2">
            {meetings.map(item => <PulseMeetingLink key={item.id} meeting={item} />)}
          </Card>
        </section>}
        {ready && active?.length === 0 && meetings.length === 0 ? <EmptyState icon="bolt" title={t('empty')} text={t('pulseEmpty')} /> : null}
        {active?.map((item) => <PulseCard key={item.id} status={item} now={now} onCalendar={setMeeting} onSchedule={setScheduling} onRefresh={() => feed.refetch()} refreshing={feed.isFetching} />)}
      </div>
      <p className="px-1 pt-4 text-caption text-ink-2">{t('pulseNote')}</p>
    </Screen>
  );
}
