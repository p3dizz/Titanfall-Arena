export const SPECIALTIES = {
  engineer: { name: 'Инженер', skills: ['Батут', 'Турель'], help: 'Ставит командный батут и мини-турель, отвлекающую гиганта.' },
  medic: { name: 'Медик', skills: ['Возродить', 'Ремонт'], help: 'На расстоянии воскрешает павшего бойца и чинит броню союзника.' },
  assassin: { name: 'Ассасин', help: 'Двойной урон молотом, 2 с невидимости после переката. Без ракет.' },
};

export const SKINS = {
  titan: { sea: 'Морской монстр', golem: 'Каменный голем', lava: 'Лавовый демон', ice: 'Ледяной великан', robot: 'Ржавый робот' },
  knight: { knight: 'Рыцарь', pirate: 'Пират', astronaut: 'Космонавт', viking: 'Викинг' },
};

export function loadout(role, input = {}) {
  const titan = role === 'titan';
  const specialty = typeof input.specialty === 'string' && Object.hasOwn(SPECIALTIES, input.specialty) ? input.specialty : 'engineer';
  const skin = typeof input.skin === 'string' && Object.hasOwn(titan ? SKINS.titan : SKINS.knight, input.skin)
    ? input.skin : titan ? 'sea' : 'knight';
  return { specialty: titan ? null : specialty, skin };
}
