export const missions = [
  { map: 'azure', name: 'Quỹ đạo Lam', count: 15, interval: 2600, travel: 13700, length: 2 },
  { map: 'belt', name: 'Vành Đai Hổ Phách', count: 18, interval: 2300, travel: 12700, length: 2 },
  { map: 'pillars', name: 'Cột Trụ Tinh Vân', count: 21, interval: 2080, travel: 11800, length: 3, boss: 3 },
  { map: 'harbor', name: 'Cảng Sao Bỏ Quên', count: 24, interval: 1830, travel: 10800, length: 3 },
  { map: 'flare', name: 'Biển Lửa Xích Dương', count: 27, interval: 1600, travel: 9700, length: 4 },
  { map: 'singularity', name: 'Tâm Ngân Hà', count: 30, interval: 1390, travel: 8800, length: 4, boss: 5 }
];

export const imageRoot = 'assets/images/typing-shooter/';
export const startingHealth = 3;
export const maxHealth = 5;
export const boostDuration = 5000;
export const pickupLifetime = 4600;

export function flightPath(stage) {
  return {
    phase: Math.random() * Math.PI * 2,
    bend: Math.random() * Math.PI * 2,
    turns: 1.1 + Math.random() * .9 + stage * .18,
    sway: .075 + Math.random() * .04 + stage * .006
  };
}

// Blend two different lateral rhythms so adjacent targets do not turn in formation.
export function flightPosition(target, ratio, field, reduced) {
  const path = target.path;
  const angle = ratio * Math.PI * 2 * path.turns;
  const center = target.originX;
  const sway = .66 * Math.sin(angle + path.phase) + .34 * Math.sin(angle * 1.79 + path.bend);
  const margin = Math.min(field.width / 2, target.width / 2 + 2);
  const x = field.width * (center + sway * path.sway * (reduced ? .35 : 1));
  const descent = ratio + Math.sin(ratio * 2 * Math.PI + path.phase) * Math.sin(ratio * Math.PI) * .045;
  const yFraction = target.originY + (1 - target.originY) * descent;
  return {
    x: Math.max(margin, Math.min(field.width - margin, x)),
    y: Math.max(0, field.height - target.height) * yFraction
  };
}

export function rollDrop(health, canDropBomb) {
  const roll = Math.random();
  if (roll < .05) return 'emitter';
  if (roll >= .05 && roll < .14 && health < maxHealth) return 'heart';
  if (roll >= .14 && roll < .18 && canDropBomb) return 'bomb';
  return '';
}
