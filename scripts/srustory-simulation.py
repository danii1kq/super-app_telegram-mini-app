"""Scripted Russian-language SruStory narrator for local development."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def includes(action, *words):
    return any(word in action for word in words)


def load_memory(raw, world):
    try:
        memory = json.loads(raw)
    except (TypeError, ValueError):
        memory = {}
    places = ('apartment', 'yard', 'ladder', 'roof') if world == 'radio' else ('cave', 'crack', 'outside')
    if not isinstance(memory, dict) or memory.get('world') != world:
        memory = {}
    state = {'world': world, 'where': memory['where'] if memory.get('where') in places else places[0]}
    for flag in ('distracted', 'has_stone', 'contact', 'lit', 'rune', 'voice', 'alternate'):
        if memory.get(flag) is True:
            state[flag] = True
    state['alternate'] = not state.get('alternate', False)
    return state


def last_frequency(action, state):
    where = state['where']
    distracted = state.get('distracted', False)
    about_neighbor = includes(action, 'сосед', 'neighbor')
    if includes(action, 'раци', 'канал', 'эфир', 'отвеч', 'radio', 'channel') or (about_neighbor and includes(action, 'спраш', 'зову')):
        already_met = state.get('contact', False)
        state['contact'] = True
        if where == 'roof':
            return 'Лера узнаёт царапину на рации. «Я видела твоего соседа у водонапорной башни». Она разворачивает мокрую карту и показывает крышу с зелёным баком.', 'radio'
        if about_neighbor:
            return 'На третьем канале голос на секунду пропадает. «Соседа не знаю. Но вчера на этом канале мужчина звал людей к водонапорной башне. Может, это он?»\n\nГолос представляется Лерой и просит подать знак, когда доберёшься до пожарной лестницы.', 'radio'
        if already_met:
            return 'Лера сразу отвечает на третьем канале. «Я всё ещё наверху». На секунду в эфир попадает тихий стук. «Мне показалось, или ты уже у лестницы? Я могу подать руку».', 'radio'
        return '«Наконец-то. Я Лера». Рация весело щёлкает, будто обрадовалась вместе с ней. «Если пойдёшь ко мне, ищи пожарную лестницу во дворе. Внутри здания лестница забита. Держим третий канал».', 'radio'

    throwing = includes(action, 'брос', 'кин', 'кид', 'швыр', 'отвлеч', 'использ', 'метну', 'throw', 'лақтыр')
    if includes(action, 'камень', 'камн', 'камен', 'камеш', 'камуш', 'stone', 'rock', 'тас') or (throwing and state.get('has_stone')):
        if where == 'roof':
            return 'С крыши хорошо видно двор. Камни, которые ты заметил, лежат в горшке в квартире. Лера кивает на щебень рядом с вентиляцией.', ''
        if not throwing:
            if where == 'ladder':
                return 'До земли с перекладины не дотянуться. Под стеной лежит несколько камней, у арки тихо. С крыши свешивается ладонь Леры.', ''
            state['has_stone'] = True
            source = 'из треснувшего горшка' if where == 'apartment' else 'из-под стены'
            return f'Ты подбираешь камень {source}. Он тяжёлый, а за аркой стоит пустая жестяная урна. Оба заражённых всё ещё достаточно близко, чтобы услышать звон.', ''
        state['distracted'] = True
        state.pop('has_stone', None)
        if distracted:
            return 'Второй звон отскакивает от стен арки. Заражённые снова тянутся туда. Один на секунду смотрит вверх, но пожарная лестница пока свободна.', ''
        return 'Камень с грохотом ударяет по жестяной урне у арки. Ближайший заражённый резко разворачивается. Второй плетётся за ним, и проход к пожарной лестнице освобождается.\n\nНа третьем канале шёпот: «С крыши всё вижу. Держись правой стены двора».', 'radio'

    if includes(action, 'проверя', 'осматрива', 'смотрю', 'прислуш', 'look', 'listen'):
        if where == 'roof':
            return 'С крыши видны тёмные окна соседнего дома и зелёный бак водонапорной башни. Лера следит за третьим каналом. На дальнем конце крыши есть мостик к пристройке.', ''
        if distracted:
            return 'Двое заражённых всё ещё топчутся у арки. Отсюда видно пожарную лестницу, но нижний пролёт проржавел. Крепче всего боковая перекладина у стены.', ''
        return 'Подъезд перекрыт двумя заражёнными. Через двор идёт короткий путь вдоль правой стены. За аркой на бетоне лежит жестяная урна, а в горшке у балкона видны камни.', ''

    if includes(action, 'спуска', 'выбег', 'бегу', 'иду', 'выхож', 'обош', 'обой', 'пробира', 'лезу', 'залеза', 'поднима', 'перебега', 'выбира', 'climb', 'cross', 'escape'):
        if where == 'roof':
            return 'Ты доходишь до края крыши. На соседнюю постройку переброшен узкий мостик. Лера указывает дальше: «За ней башня. Отсюда можно позвать соседа по рации прежде, чем спускаться».', ''
        if where == 'ladder':
            state['where'] = 'roof'
            state['contact'] = True
            return 'Пожарная лестница скрипит едва слышно. На последней перекладине сверху появляется рука и помогает тебе перелезть через край.\n\n«Лера. Теперь мы хотя бы вдвоём». Она убавляет звук рации и кивает на водонапорную башню за крышами.', ''
        if where == 'yard' or (distracted and includes(action, 'лестниц', 'крыш', 'перекладин', 'climb')):
            state['where'] = 'ladder'
            return 'Ты добираешься до нижней перекладины пожарной лестницы. Двое у арки смотрят в другую сторону. Над тобой шевелится тень, а из рации слышно: «Это я. Поднимайся».', 'radio'
        if distracted:
            state['where'] = 'yard'
            return 'Ты проходишь вдоль правой стены двора, пока заражённые толкутся у арки. У пожарной лестницы попадаешь в тень здания. До нижней перекладины рукой подать.', ''
        return 'Ты приоткрываешь дверь ровно на палец. За подъездом двое заражённых, и оба перекрывают короткий путь во двор. Рядом с балконом есть камни, а далеко у арки стоит жестяная урна.', ''

    if where == 'ladder':
        return 'Ты замираешь на пожарной лестнице. Над краем крыши мелькает ладонь Леры. У арки по-прежнему тихо, нижняя перекладина под тобой чуть вибрирует.', ''
    if where == 'yard':
        return 'В тени у стены тебя пока не замечают. Слева арка с заражёнными, справа пожарная лестница. Третий канал рации ещё открыт.', ''
    if where == 'roof':
        return 'Лера садится возле вентиляционной трубы. Ветер несёт с башни едва различимый голос. Она протягивает тебе рацию и ждёт, что ты решишь.', ''
    clue = 'Двое заражённых у арки. Двор можно пересечь.' if distracted else 'Двое заражённых у подъезда. У балкона есть камни.'
    sound = 'Щеколда тихо звякает.' if state['alternate'] else 'Над двором гаснет фонарь.'
    return f'{sound} {clue}\n\nНа доме напротив видна пожарная лестница. Рация осталась на третьем канале.', ''


def zero_rank(action, state):
    if state['where'] == 'outside':
        if includes(action, 'маг', 'каст', 'заклин', 'рун', 'magic'):
            return 'Фиолетовая искра ложится на камень у входа. В ответ вспыхивает метка на далёкой башне. Система тихо сообщает: «Обнаружен ещё один носитель ранга 0».', 'system'
        return 'На свежем воздухе голос из пещеры больше не слышен. У тропы растут светящиеся папоротники, а на вершине холма загорается метка, похожая на ту, что у тебя на руке.', ''

    if includes(action, 'факел', 'torch', 'алау'):
        state['lit'] = True
        return 'Факел холодный, но как только берёшься за рукоять, на конце вырастает фиолетовое пламя. Оно освещает руническую насечку у щели. Со стороны уступа шепчут: «Вот теперь ты меня почти видишь».', ''
    if includes(action, 'маг', 'каст', 'заклин', 'рун', 'волшеб', 'magic', 'rune', 'сиқыр'):
        repeated = state.get('rune', False)
        state['rune'] = True
        if repeated:
            return 'Насечка уже горит. Второй всплеск магии выхватывает из темноты стеклянную маску под уступом. Система на миг показывает: «Один выход разблокирован».', 'system'
        return 'Магия срабатывает рывком. Рунная насечка вспыхивает, и щель сдвигается, выпуская свежий воздух. В глубине пещеры что-то перестаёт дышать.\n\n[Система частично восстановлена.]', 'system'
    if includes(action, 'голос', 'спраш', 'зову', 'уступ', 'слуша', 'voice', 'listen'):
        if state.get('voice'):
            return '«Ищи меня у башни», отвечает голос. Из темноты под уступом катится стеклянная маска. Как только она попадает на свет, дыхание за уступом исчезает.', ''
        state['voice'] = True
        return 'Голос отвечает уже с другого края уступа: «Я помню твоё имя. Ты моё тоже помнил, пока Система не погасла». Он замолкает. В тишине слышно, как вода уходит за щель.', ''
    if includes(action, 'выход', 'выхож', 'выбира', 'наруж', 'иду', 'щел', 'свет', 'улиц', 'ползу', 'exit', 'leave', 'сырт'):
        if state.get('rune'):
            state['where'] = 'outside'
            return 'Ты протискиваешься между камнями и выходишь на заросшую тропу. За спиной щель медленно закрывается. На холме видна башня, и на её стене светится та же насечка, что в пещере.', ''
        state['where'] = 'crack'
        clue = 'При свете факела особенно ясно видна руна на боковой стенке.' if state.get('lit') else 'Рядом с щелью пальцы нащупывают насечку, похожую на руну.'
        return f'У щели тянет воздухом, но плита застряла. {clue}\n\nСистема на запястье вспыхивает в такт руне, будто просит к ней прикоснуться.', 'system'
    hint = 'За щелью слышны птицы, а руна на камне ждёт прикосновения.' if state['where'] == 'crack' else 'Факел лежит рядом. За уступом кто-то неровно дышит, а слева тянет воздухом.'
    return f'Вода под ногами тихо уходит в шов между камнями. {hint}', ''


class Simulation(BaseHTTPRequestHandler):
    calls = 0
    counter_lock = threading.Lock()

    def reply(self, data, code=200):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path != '/':
            self.reply({}, 404)
            return
        with self.counter_lock:
            count = type(self).calls
        self.reply({'mode': 'simulation', 'language': 'ru', 'calls': count})

    def do_POST(self):
        if self.path != '/chat/completions':
            self.reply({}, 404)
            return
        if self.headers.get('Authorization') != 'Bearer story-local-fixture':
            self.reply({}, 401)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 128 * 1024:
                raise ValueError('invalid length')
            request = json.loads(self.rfile.read(length))
            system, content = (message['content'] for message in request['messages'])
            turn = json.loads(content)
            action = turn['action'].casefold().replace('ё', 'е')
            if 'Matching effect: radio.' in system:
                world = 'radio'
            elif 'Matching effect: system.' in system:
                world = 'system'
            else:
                raise ValueError('unknown story')
            state = load_memory(turn['memory'], world)
        except (AttributeError, TypeError, ValueError, KeyError):
            self.reply({}, 400)
            return
        text, effect = last_frequency(action, state) if world == 'radio' else zero_rank(action, state)
        scene = {'text': text, 'memory': json.dumps(state, ensure_ascii=False, separators=(',', ':'))}
        if effect:
            scene['effect'] = effect
        with self.counter_lock:
            type(self).calls += 1
        self.reply({'choices': [{'finish_reason': 'stop', 'message': {'content': json.dumps(scene, ensure_ascii=False)}}]})


if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', 8098), Simulation).serve_forever()
