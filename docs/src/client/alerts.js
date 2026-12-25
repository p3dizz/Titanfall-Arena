export function arenaAlert(snap, knight) {
  if (!snap || snap.map !== 'island') return '';
  if (knight && snap.entities.some(e => e.meta?.collapseAt && Math.abs(e.p[0] - knight.p[0]) < e.size[0] / 2 + .25 && Math.abs(e.p[2] - knight.p[2]) < e.size[2] / 2 + .25)) {
    return 'Берег обрушится! Беги в центр';
  }
  if (!snap.hazard) return '';
  const { type, startsAt, endsAt } = snap.hazard;
  const warning = snap.time < startsAt;
  const label = type === 'lava' ? 'Подъём лавы' : 'Метеоритный дождь';
  const action = type === 'lava' ? 'Поднимись на скалы' : 'Уходи из кругов';
  return `${label} ${warning ? 'через ' : '· '}${Math.ceil((warning ? startsAt : endsAt) - snap.time)} с${knight ? ' · ' + action : ''}`;
}
