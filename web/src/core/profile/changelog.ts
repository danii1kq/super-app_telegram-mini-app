import type { Lang } from '@/shared/i18n';

/** One short line of user-visible change, in every supported language. */
type Note = Record<Lang, string>;

export interface Release {
  version: string;
  date: string;
  added?: Note[];
  fixed?: Note[];
  removed?: Note[];
}

const n = (ru: string, kk: string, en: string): Note => ({ ru, kk, en });

/**
 * What changed, in the words a person using the app would recognise.
 *
 * Only visible behaviour belongs here. No internal names, addresses, account
 * identifiers or implementation details: a release note is not a system log.
 */
export const RELEASES: Release[] = [
  {
    version: '0.2.0',
    date: '2026-11-17',
    added: [
      n('Панель модератора: жалобы, скрытие публикаций и предупреждения.',
        'Модератор панелі: шағымдар, жарияланымдарды жасыру және ескертулер.',
        'Moderator panel: reports, hiding posts and warnings.'),
      n('Панель администратора: управление ролями и блокировками.',
        'Әкімші панелі: рөлдер мен бұғаттауларды басқару.',
        'Admin panel: manage roles and blocks.'),
      n('Жалоба на публикацию, комментарий или человека.',
        'Жарияланымға, пікірге немесе адамға шағым беру.',
        'Report a post, comment or person.'),
      n('Счётчик друзей в профиле: список можно скрыть, оставив только число.',
        'Профильдегі достар саны: тізімді жасырып, тек санын қалдыруға болады.',
        'A friends count on the profile: hide the list and keep only the number.'),
    ],
    fixed: [
      n('Скрытые публикации больше не появляются в ленте и в профиле.',
        'Жасырылған жарияланымдар лента мен профильде көрінбейді.',
        'Hidden posts no longer appear in the feed or profiles.'),
    ],
  },
  {
    version: '0.1.5',
    date: '2026-11-17',
    added: [
      n('Экран «Что нового» по нажатию на версию в Настройках.',
        '«Жаңалықтар» экраны Параметрлердегі нұсқаны басқанда ашылады.',
        'A "What\'s new" screen from the version in Settings.'),
      n('SruTinder: отдельные экраны мэтчей и анкет, свайп карточек, «кто меня лайкнул», отмена промаха и размэтч.',
        'SruTinder: мэтчтер мен анкеталардың жеке экрандары, картаны сырғыту, «мені ұнатқандар», қателікті болдырмау және мэтчтен шығу.',
        'SruTinder: separate matches and profile screens, card swiping, "who liked me", undo a pass and unmatch.'),
      n('В профиле человека показаны публикации, чип состояния и кнопки действий.',
        'Адам профилінде жарияланымдар, күй белгісі және әрекет түймелері көрсетіледі.',
        'A person\'s profile shows posts, a status chip and action buttons.'),
    ],
    fixed: [
      n('Фото в SruTinder открывается только после лайка или совпадения.',
        'SruTinder фотосуреті тек лайк немесе сәйкестіктен кейін ашылады.',
        'SruTinder photos open only after a like or a match.'),
      n('Переключатели уведомлений показывают их настоящее состояние.',
        'Хабарландыру қосқыштары нақты күйін көрсетеді.',
        'Notification switches show their real state.'),
      n('Красная кнопка оплаты Kaspi и убран лишний значок у поддержки.',
        'Kaspi төлеу түймесі қызыл, қолдау жанындағы артық белгі алынды.',
        'A red Kaspi payment button and no stray icon by support.'),
    ],
  },
  {
    version: '0.1.4',
    date: '2026-11-16',
    fixed: [
      n('Фото теперь видно внутри отдельной публикации.',
        'Фото енді жеке жарияланымның ішінде көрінеді.',
        'Photos now show inside a single post.'),
      n('Профиль человека стал компактнее, публикации открываются сеткой.',
        'Адам профилі ықшамдалып, жарияланымдар тор түрінде ашылады.',
        'A person\'s profile is more compact, with posts in a grid.'),
      n('Карточки каталога выровнены на казахском языке.',
        'Каталог карточқалары қазақ тілінде теңестірілді.',
        'Catalogue cards line up in Kazakh.'),
      n('Меню навигации больше не пропадает при открытии экрана.',
        'Экран ашылғанда навигация мәзірі жоғалып кетпейді.',
        'Navigation no longer disappears while a screen loads.'),
      n('Обновление свайпом получило новую анимацию.',
        'Сырғытып жаңартудың анимациясы өзгерді.',
        'Pull-to-refresh has a new animation.'),
    ],
    removed: [
      n('Пункт «Заглушить диалог» в Настройках.',
        'Параметрлердегі «Диалогты өшіру» тармағы.',
        'The "Mute dialog" item in Settings.'),
    ],
  },
  {
    version: '0.1.3',
    date: '2026-11-16',
    added: [
      n('Друзья вместо подписок: заявки, принятие и удаление.',
        'Жазылымдардың орнына достар: өтініштер, қабылдау және жою.',
        'Friends instead of follows: requests, accepting and removing.'),
      n('Аватарки Telegram в профилях и публикациях.',
        'Профиль мен жарияланымдардағы Telegram аватарлары.',
        'Telegram avatars in profiles and posts.'),
      n('Фото и GIF в публикациях и комментариях.',
        'Жарияланымдар мен пікірлердегі фото және GIF.',
        'Photos and GIFs in posts and comments.'),
      n('SruWork: задания, отклики и выбор исполнителя.',
        'SruWork: тапсырмалар, жауаптар және орындаушыны таңдау.',
        'SruWork: jobs, applications and choosing a worker.'),
    ],
    removed: [
      n('SruNotes убран из каталога. Старые заметки не удалены.',
        'SruNotes каталогтан алынды. Ескі жазбалар жойылмады.',
        'SruNotes removed from the catalogue. Old notes are kept.'),
    ],
  },
];
