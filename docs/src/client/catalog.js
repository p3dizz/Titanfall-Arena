export const ARENAS = [
  { id: 'island', index: '05', label: 'Остров', english: 'ISLAND', tag: 'МОРСКАЯ КРЕПОСТЬ', summary: 'Гигант поднимается из моря. Укройся за развалинами, используй скалы и доберись до пушки за мостом.' },
  { id: 'altar', index: '01', label: 'Алтарь', english: 'ALTAR', tag: 'ДРЕВНИЕ РУИНЫ', summary: 'Колонны и навесные площадки окружают древний алтарь. Пробейся через центр или обойди титана по островам.' },
  { id: 'summit', index: '02', label: 'Вершина', english: 'SUMMIT', tag: 'ГОРНЫЙ ХРЕБЕТ', summary: 'Верхние площадки дают хороший обзор, но узкие мосты оставляют мало места для ошибки.' },
  { id: 'islands', index: '03', label: 'Парящие острова', english: 'FLOATING ISLANDS', tag: 'ОСТРОВА В ОБЛАКАХ', summary: 'Разрушаемые мосты связывают острова. Когда исчезает дорога, выручает крюк.' },
  { id: 'temple', index: '04', label: 'Руины храма', english: 'RUINED TEMPLE', tag: 'ЗАБЫТЫЙ ХРАМ', summary: 'Пробирайся под арками, прячься за колоннами и ищи обходы в руинах.' },
];

export const RULESETS = [
  { id: 'brawl', label: 'Потасовка', english: 'BRAWL', icon: 'swords', summary: 'Разбей броню и уничтожь ядро, пока у команды остались возрождения.' },
  { id: 'tower', label: 'Башня', english: 'TOWER', icon: 'tower', summary: 'Захватывай башни и удерживай их, чтобы заработать очки до конца раунда.' },
  { id: 'capture', label: 'Захват', english: 'CAPTURE', icon: 'gem', summary: 'Найди артефакты и донеси их до точек доставки.' },
  { id: 'classic', label: 'Классика', english: 'CLASSIC', icon: 'shield', summary: 'Бомбы и щиты. Крюки и молоты остаются за пределами арены.' },
  { id: 'sandbox', label: 'Песочница', english: 'SANDBOX', icon: 'flask', summary: 'Меняй правила физики, расставляй объекты и отрабатывай приёмы.' },
];
export const arenaById = id => ARENAS.find(a => a.id === id) ?? ARENAS[0];
export const modeById = id => RULESETS.find(m => m.id === id) ?? RULESETS[0];

export const INPUTS = {
  skill: ['Батут / Воскрешение', 'KeyG'], secondary: ['Турель / Ремонт', 'KeyV'],
  forward: ['Вперёд', 'KeyW'], back: ['Назад', 'KeyS'], left: ['Влево', 'KeyA'], right: ['Вправо', 'KeyD'],
  jump: ['Прыжок', 'Space'], sprint: ['Ускорение', 'ShiftLeft'], roll: ['Перекат', 'ControlLeft'],
  attack: ['Атака', 'Mouse0'], block: ['Блок / прицел', 'Mouse2'], interact: ['Взаимодействие', 'KeyE'],
  grapple: ['Крюк-кошка', 'KeyQ'], reload: ['Перезарядка', 'KeyR'], bomb: ['Метнуть бомбу', 'KeyF'],
};

export const shortCode = code => ({ Space: 'ПРОБЕЛ', ShiftLeft: 'SHIFT', ShiftRight: 'SHIFT R', ControlLeft: 'CTRL', ControlRight: 'CTRL R', Mouse0: 'ЛКМ', Mouse1: 'СКМ', Mouse2: 'ПКМ', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code] ?? code?.replace(/^(Key|Digit)/, '') ?? '—');
