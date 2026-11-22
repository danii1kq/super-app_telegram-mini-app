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
 * Only things the user can see or do belong here. No internal names, addresses,
 * account identifiers or implementation details: a release note is not a system
 * log, and nobody opens it to learn how the server works.
 */
export const RELEASES: Release[] = [
  {
    version: '0.3.10',
    date: '2026-11-22',
    added: [
      n('В Ленте можно переключаться на посты друзей и сохранять публикации в личные закладки.',
        'Таспада достарыңның жазбаларына ауысып, жазбаларды жеке бетбелгілерге сақтауға болады.',
        'Switch to friends’ posts or save feed posts to private bookmarks.'),
      n('В «Активности» можно открыть непрочитанные события и отметить все события прочитанными.',
        '«Белсенділік» бөлімінде оқылмаған оқиғаларды ашып, барлығын оқылған деп белгілеуге болады.',
        'Filter unread events in Activity and mark all events as read.'),
      n('Текст черновика поста восстанавливается при повторном открытии приложения на том же устройстве.',
        'Қолданбаны сол құрылғыда қайта ашқанда жазба нобайының мәтіні қалпына келеді.',
        'Post draft text is restored when you reopen the app on the same device.'),
      n('Дедлайн из SruWork можно добавить в личный календарь SruDay и выбрать напоминание через бота.',
        'SruWork мерзімін SruDay жеке күнтізбесіне қосып, бот арқылы еске салуды таңдауға болады.',
        'Add a SruWork deadline to your personal SruDay calendar and choose a bot reminder.'),
    ],
    fixed: [
      n('Кнопка «Поделиться» теперь выглядит как стрелка влево и оформлена в стиле лайка и комментариев.',
        '«Бөлісу» батырмасы енді солға бағытталған жебемен көрсетіліп, пікір және ұнату батырмаларымен бір стильде.',
        'The Share button now uses a left arrow styled like the Like and Comment buttons.'),
    ],
  },
  {
    version: '0.3.9',
    date: '2026-11-21',
    added: [
      n('Кнопка «Поделиться» теперь выглядит как изогнутая стрелка. У постов в Ленте и SruArt появился счётчик отправок через Telegram и копирований ссылки.',
        '«Бөлісу» батырмасы енді иілген жебе түрінде. Таспа мен SruArt жазбаларында Telegram арқылы бөлісу мен сілтемені көшіру саны көрсетіледі.',
        'Share uses a curved arrow. Posts in the feed and SruArt show how often people opened Telegram sharing or copied the link.'),
    ],
    fixed: [
      n('Если сервер занят обработкой картинки, приложение повторяет отправку само. Ошибку не приходится повторять вручную.',
        'Сервер суретті өңдеумен бос болса, қолданбама жіберуді өзі қайталайды. Қатені қолмен қайталауға тура келмейді.',
        'When the server is busy processing an image, the app retries the upload on its own. You no longer have to resend it by hand.'),
      n('Списки расходов и людей в SruSplit обновляются реже и не мешают приложению в фоне.',
        'SruSplit-тегі шығындар мен адамдар тізімі сирек жаңарады және қолданбаны фонда бейермейді.',
        'SruSplit expense and people lists refresh less often and no longer keep working in the background.'),
      n('Часы в SruPulse останавливаются, когда приложение свёрнуто.',
        'SruPulse сағаттары қолданба жабылғанда тоқтайды.',
        'The SruPulse clock stops when the app is closed.'),
    ],
  },
  {
    version: '0.3.8',
    date: '2026-11-21',
    added: [
      n('Постами, комментариями и профилями в Ленте и SruArt можно делиться в Telegram или копировать ссылку. Ссылка открывает нужный ответ в ветке.',
        'Лента мен SruArt-та жазбаларды, пікірлерді және профильдерді Telegram арқылы бөлісуге немесе сілтемесін көшіруге болады. Сілтеме тармақтағы тиісті жауапты ашады.',
        'Share posts, comments and profiles from the feed and SruArt via Telegram or copy the link. Comment links open the exact reply.'),
      n('В настройках появилась «Активность» с ответами, заявками в друзья и решениями по апелляциям. О новых ответах и апелляциях может сообщать бот.',
        'Баптауларда жауаптар, достық өтініштері және апелляция шешімдері бар «Белсенділік» бөлімі пайда болды. Бот жауаптар мен апелляциялар туралы хабарлай алады.',
        'Activity in Settings shows replies, friend requests and appeal decisions. You can opt in to bot messages for replies and appeals.'),
    ],
    fixed: [
      n('Повторная отправка публикации после сбоя сохраняет один пост с фото или GIF. При ошибке в форме остаются текст и выбранный файл.',
        'Қате болғаннан кейін қайта жіберілген жазба фото немесе GIF-пен бірге бір рет сақталады. Қате болса, мәтін мен таңдалған файл пішінде қалады.',
        'Retrying a failed publish keeps one post with its photo or GIF. The composer retains your text and selected file after an error.'),
    ],
  },
  {
    version: '0.3.7',
    date: '2026-11-21',
    added: [
      n('В настройках появились «Мои ограничения». Там можно посмотреть скрытое, узнать причину наказания и подать апелляцию.',
        'Баптауларға «Менің шектеулерім» қосылды. Онда жасырылған жазбалар мен жаза себептері көрсетіледі және апелляция жіберуге болады.',
        'My restrictions in Settings shows hidden content and penalties and lets you submit an appeal.'),
      n('В правилах уточнены запрет сексуального контента в основной Ленте и назначение спойлера NSFW в SruArt.',
        'Ережелерде негізгі лентадағы сексуалдық мазмұнға тыйым және SruArt-тағы NSFW спойлерінің мақсаты түсіндірілді.',
        'The rules clarify the main feed’s sexual content ban and the NSFW spoiler in SruArt.'),
    ],
    fixed: [
      n('Лента SruArt теперь показывает крупные карточки на телефоне и сетку на широком экране. Календарь и каталог лучше используют ширину планшета и ПК.',
        'SruArt лентасы телефонда ірі карточкалармен, кең экранда тормен көрсетіледі. Күнтізбе мен каталог планшет пен компьютер енін тиімді пайдаланады.',
        'SruArt shows large cards on phones and a grid on wider screens. The calendar and catalogue use tablet and desktop space better.'),
      n('Одна кнопка раскрывает всю ветку ответов. Модератор может вернуть скрытый пост или комментарий из решённой жалобы.',
        'Бір батырма жауаптардың бүкіл тармағын ашады. Модератор шешілген шағымнан жасырылған жазбаны немесе пікірді қайтара алады.',
        'One button opens the whole reply branch. Moderators can restore hidden posts and comments from resolved reports.'),
      n('Каталог подбирает число колонок по ширине окна. На планшетах и ПК карточки занимают больше доступного места.',
        'Каталог баған санын терезе еніне қарай таңдайды. Планшет пен компьютерде карточкалар қолжетімді орынды көбірек пайдаланады.',
        'The app catalogue adjusts its column count to the window width, making better use of tablet and desktop space.'),
      n('В профиле SruArt значок жалобы расположен справа от ника. Обновлены шапки «Классика» и «Минимализм», в настройках появились миниатюры вариантов.',
        'SruArt профилінде шағым белгісі аттың оң жағында орналасқан. «Классика» және «Минимализм» тақырыптары жаңартылып, баптауларда нұсқалардың алдын ала көріністері қосылды.',
        'In SruArt profiles, the report icon sits beside the name. The Classic and Minimal headers have a new layout, with previews in the profile editor.'),
    ],
  },
  {
    version: '0.3.6',
    date: '2026-11-20',
    added: [
      n('В Ленте и SruArt ответы открываются ветками. Можно ответить под нужным комментарием и отправить фото без текста.',
        'Лента мен SruArt-та жауаптар тармақтарға бөлінеді. Пікірдің астында жауап беріп, мәтінсіз фото жіберуге болады.',
        'The feed and SruArt have collapsible reply threads. Reply below any comment and send a photo on its own.'),
      n('По нажатию на аватар в профиле открывается полное фото. На странице поддержки номер карты Kaspi Gold показан группами по четыре цифры.',
        'Профильдегі аватарды түрткенде толық сурет ашылады. Қолдау бетінде Kaspi Gold нөмірі төрт цифрдан топталып көрсетіледі.',
        'Tap a profile avatar to view the full photo. The support page displays the Kaspi Gold card number in groups of four.'),
    ],
    fixed: [
      n('Сжатые скрипты и стили уменьшают трафик, а на медленной сети приложение откладывает фоновые загрузки.',
        'Сығылған скрипттер мен стильдер трафикті азайтады, ал баяу желіде фондық жүктеулер кейінге қалдырылады.',
        'Compressed scripts and styles reduce traffic, and background downloads wait on slow connections.'),
      n('В Ленте можно удалить свои комментарии и ответы. Лента и SruArt спрашивают подтверждение перед удалением.',
        'Лентада өз пікірлеріңіз бен жауаптарыңызды жоя аласыз. Лента мен SruArt жою алдында растауды сұрайды.',
        'You can delete your own comments and replies in the feed. The feed and SruArt ask for confirmation before deleting.'),
    ],
  },
  {
    version: '0.3.5',
    date: '2026-11-20',
    fixed: [
      n('Переходы, нажатия и открытие диалогов стали плавнее. Шапки совпадают с фоном страницы, а в Telegram работает нативная кнопка «Назад».',
        'Экран ауысуы, батырмаларды басу және диалогтардың ашылуы бірқалыпты болды. Тақырып жолағы бет фонына сай, Telegram-да кіріктірілген «Артқа» батырмасы жұмыс істейді.',
        'Screen transitions, button presses, and dialogs are smoother. Headers match the page background and use Telegram’s Back button.'),
      n('В Ленте редактор открывается компактным плюсом. Кнопки поддержки используют фирменные значки DonationAlerts и Kaspi.',
        'Лентада редактор ықшам плюс арқылы ашылады. Қолдау батырмаларында DonationAlerts және Kaspi белгілері қолданылады.',
        'A compact plus opens the feed editor. The support buttons use the DonationAlerts and Kaspi marks.'),
    ],
  },
  {
    version: '0.3.4',
    date: '2026-11-19',
    added: [
      n('На комментарии в Ленте и SruArt можно отвечать с цитатой.',
        'Лента мен SruArt-та пікірлерге дәйексөзбен жауап беруге болады.',
        'Reply to comments with a quote in the feed and in SruArt.'),
      n('Обновлены каталог приложений, навигация, календарь и профиль.',
        'Қолданбалар каталогы, навигация, күнтізбе және профиль жаңартылды.',
        'Updated the app directory, navigation, calendar, and profile.'),
    ],
    fixed: [
      n('Лента быстрее загружает аватарки и комментарии. Фото и GIF отображаются в комментариях, а повтор загрузки файла не дублирует сообщение.',
        'Лента аватарлар мен пікірлерді жылдамырақ жүктейді. Фотолар мен GIF пікірлерде көрсетіледі, файлды қайта жүктегенде пікір қайталанбайды.',
        'The feed loads avatars and comments faster. Photos and GIFs appear in comments, and retrying a file upload preserves the original comment.'),
    ],
  },
  {
    version: '0.3.3',
    date: '2026-11-19',
    fixed: [
      n('В SruArt быстрее загружаются аватарки и превью работ. Уменьшенные копии сжимаются без потерь, а полная версия доступна по нажатию.',
        'SruArt-та аватарлар мен жұмыстардың нобайлары жылдам жүктеледі. Кішірейтілген көшірмелер сапа жоғалтпай сығылады, толық нұсқасы түрткенде ашылады.',
        'SruArt loads avatars and artwork previews faster. Smaller copies use lossless compression, and tapping opens the full-size artwork.'),
    ],
  },
  {
    version: '0.3.2',
    date: '2026-11-19',
    added: [
      n('В SruArt появился полноэкранный просмотр с увеличением, комментарии внутри работы и жалобы на работы и галереи.',
        'SruArt-та толық экранда үлкейтіп қарау, жұмыс ішіндегі пікірлер және жұмыстар мен галереяларға шағым беру қосылды.',
        'SruArt adds a full-screen viewer with zoom, comments on the artwork page, and artwork and gallery reports.'),
      n('Добавлены правила SruNal и SruArt и поддержка проекта через DonationAlerts.',
        'SruNal мен SruArt ережелері және DonationAlerts арқылы жобаны қолдау қосылды.',
        'SruNal and SruArt rules and support through DonationAlerts are now available.'),
    ],
    fixed: [
      n('Ссылки на работы и галереи открываются через Telegram. Картинки в ленте и галереях загружаются как лёгкие превью.',
        'Жұмыстар мен галереялар сілтемелері Telegram арқылы ашылады. Лента мен галереялардағы суреттер шағын алдын ала көрініс ретінде жүктеледі.',
        'Artwork and gallery links open through Telegram. Feeds and galleries load lightweight image previews.'),
    ],
  },
  {
    version: '0.3.1',
    date: '2026-11-19',
    added: [
      n('В SruArt можно делиться работами и галереями в Telegram, просить обратную связь и скрывать изображения под спойлером NSFW.',
        'SruArt-та жұмыстар мен галереяларды Telegram-да бөлісуге, пікір сұрауға және суреттерді NSFW спойлерінің артына жасыруға болады.',
        'SruArt lets you share artworks and galleries in Telegram, ask for feedback, and hide images behind an NSFW spoiler.'),
      n('Добавлены новые форматы мероприятий и публикации без заголовка.',
        'Іс-шаралардың жаңа форматтары және тақырыпсыз жарияланымдар қосылды.',
        'New event formats and posts without a title are now available.'),
    ],
  },
  {
    version: '0.3.0',
    date: '2026-11-19',
    added: [
      n('SruArt BETA: лента артов, подписки на художников, лайки, комментарии и сохранённые работы.',
        'SruArt BETA: суреттер лентасы, суретшілерге жазылу, лайктар, пікірлер және сақталған жұмыстар.',
        'SruArt BETA adds an art feed, artist follows, likes, comments and saved artworks.'),
      n('Своя галерея с баннером, темами, разделами и настройками оформления. Готовый арт можно дополнить скетчами и этапами работы.',
        'Баннері, тақырыптары, бөлімдері және безендіру баптаулары бар өз галереяң. Дайын жұмысқа нобайлар мен кезеңдер қосуға болады.',
        'Customize your gallery with a banner, themes and sections. Add sketches and process images alongside finished artwork.'),
      n('Конкурсы художников с голосованием и файлами задания для участников.',
        'Қатысушыларға арналған тапсырма файлдары және дауыс беруі бар суретшілер байқаулары.',
        'Artist contests include voting and downloadable task files for participants.'),
    ],
    fixed: [
      n('Дата публикации теперь под именем автора. Статус дружбы вынесен на отдельную строку в профиле.',
        'Жарияланым күні автор атының астында. Профильдегі достық күйі бөлек жолға шығарылды.',
        'Post dates appear below the author name. Friendship status has its own row in profiles.'),
    ],
  },
  {
    version: '0.2.1',
    date: '2026-11-18',
    added: [
      n('В приложениях появился SruSkid: акции магазинов Алматы, сравнение цен, списки покупок и уведомления о скидках.',
        'Қолданбаларға SruSkid қосылды: Алматы дүкендерінің акциялары, бағаларды салыстыру, сатып алу тізімдері және жеңілдік хабарламалары.',
        'SruSkid is now in Apps: Almaty grocery deals, price comparisons, shopping lists and price alerts.'),
    ],
    fixed: [
      n('На публикацию можно пожаловаться после её открытия. Кнопка получила понятный значок.',
        'Жарияланымды ашқаннан кейін шағым беруге болады. Түйменің белгішесі жаңартылды.',
        'Open a post to report it using the updated report icon.'),
    ],
  },
  {
    version: '0.2.0',
    date: '2026-11-17',
    fixed: [
      n('Жалобы открываются в отдельном окне с выбором причины. Исправлены действия модератора по публикациям.',
        'Шағымдар себепті таңдайтын бөлек терезеде ашылады. Модератордың жарияланымдарға қатысты әрекеттері түзетілді.',
        'Reports open in a separate dialog with reason selection. Moderator actions now target the correct post author.'),
    ],
    added: [
      n('Теперь можно пожаловаться на публикацию, комментарий или человека.',
        'Енді жарияланымға, пікірге немесе адамға шағым беруге болады.',
        'You can now report a post, a comment or a person.'),
      n('В профиле появился счётчик друзей. Список можно спрятать, оставив только число.',
        'Профильде достар саны пайда болды. Тізімді жасырып, тек санын қалдыруға болады.',
        'A friends count appeared on profiles. You can hide the list and keep only the number.'),
      n('Скрытые публикации и комментарии больше не мешаются в ленте.',
        'Жасырылған жарияланымдар мен пікірлер лентада көрінбейді.',
        'Hidden posts and comments no longer show up in the feed.'),
    ],
  },
  {
    version: '0.1.5',
    date: '2026-11-17',
    added: [
      n('По нажатию на версию в Настройках открывается «Что нового».',
        'Параметрлердегі нұсқаны басқанда «Жаңалықтар» ашылады.',
        'Tap the version in Settings to see what changed.'),
      n('SruTinder: свайп карточек, отдельные экраны мэтчей и анкет, «кто меня лайкнул».',
        'SruTinder: картаны сырғыту, мэтчтер мен анкеталардың жеке экрандары, «мені кім лайктады».',
        'SruTinder: swipe cards, separate screens for matches and profiles, see who liked you.'),
      n('В SruTinder можно вернуть случайный пропуск и размэтчиться.',
        'SruTinder-де кездейсоқ өткізіп жібергенді қайтаруға және мэтчтен шығуға болады.',
        'In SruTinder you can undo a pass and unmatch.'),
    ],
    fixed: [
      n('Фото в SruTinder теперь видно только после лайка или совпадения.',
        'SruTinder фотосуреті енді тек лайк немесе сәйкестіктен кейін көрінеді.',
        'SruTinder photos are now shown only after a like or a match.'),
      n('Переключатели уведомлений показывают их настоящее состояние.',
        'Хабарландыру қосқыштары нақты күйін көрсетеді.',
        'Notification switches now show their real state.'),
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
  {
    version: '0.1.2',
    date: '2026-11-15',
    added: [
      n('В каталоге появился полный Docgen: заказы и документы внутри SruNal.',
        'Каталогта толық Docgen пайда болды: тапсырыстар мен құжаттар SruNal ішінде.',
        'The full Docgen arrived in the catalogue: orders and documents inside SruNal.'),
      n('События SruDay хранятся в SruNal и доступны без отдельного приложения.',
        'SruDay оқиғалары SruNal ішінде сақталып, бөлек қолданбасыз қолжетімді.',
        'SruDay events are stored in SruNal and work without a separate app.'),
    ],
    fixed: [
      n('Ссылки из бота открывают нужное приложение, вход через Telegram проверяется.',
        'Боттағы сілтемелер қажетті қолданбаны ашады, Telegram арқылы кіру тексеріледі.',
        'Links from the bot open the right app and Telegram sign-in is verified.'),
      n('Диспетчер времени и часовой пояс в Настройках работают как надо.',
        'Параметрлердегі уақыт белдеуі дұрыс жұмыс істейді.',
        'The time zone in Settings works as expected.'),
    ],
  },
  {
    version: '0.1.1',
    date: '2026-11-15',
    added: [
      n('Тёмная тема стала читаемой, а SruPulse показывает статусы нужной аудитории.',
        'Қараңғы тақырып оқымды болды, SruPulse күйлерді қажетті аудиторияға көрсетеді.',
        'The dark theme became readable and SruPulse shows statuses to the right audience.'),
    ],
    fixed: [
      n('Одновременный вход и список диалогов больше не ломаются.',
        'Бір уақытта кіру және сөйлесулер тізімі бұзылмайды.',
        'Concurrent sign-in and the conversation list no longer break.'),
      n('Подписи кнопок и даты следуют выбранному языку.',
        'Түйме жазылымдары мен күндер таңдалған тілге сүйенеді.',
        'Button labels and dates follow the chosen language.'),
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-11',
    added: [
      n('Первый выпуск SruNal: лента, календарь и каталог приложений.',
        'SruNal-дың алғашқы шығарылымы: лента, күнтізбе және қолданбалар каталогы.',
        'The first release of SruNal: a feed, a calendar and an app catalogue.'),
      n('Приложения в каталоге: Docgen, SruDay, SruNotes, SruSplit и SruPulse.',
        'Каталогтағы қолданбалар: Docgen, SruDay, SruNotes, SruSplit және SruPulse.',
        'Apps in the catalogue: Docgen, SruDay, SruNotes, SruSplit and SruPulse.'),
      n('Вход через Telegram, личные сообщения, комментарии и просмотр публикаций.',
        'Telegram арқылы кіру, жеке хабарламалар, пікірлер мен жарияланымдарды қарау.',
        'Telegram sign-in, private messages, comments and post views.'),
      n('SruSplit считает доли точно и рисует чеки с распознаванием.',
        'SruSplit үлестерді дәл есептейді және чектерді таниды.',
        'SruSplit computes exact shares and recognises receipts.'),
      n('SruFarm, SruAura и SruTinder появились в каталоге.',
        'SruFarm, SruAura және SruTinder каталогта пайда болды.',
        'SruFarm, SruAura and SruTinder joined the catalogue.'),
    ],
  },
];
