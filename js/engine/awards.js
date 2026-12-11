const AWARDS = [
  ['stolen', '💰 약탈왕'], ['mined', '⛏️ 채굴왕'], ['kills', '⚔️ 킬왕'],
  ['blocks', '🛡️ 수비왕'], ['deposited', '🏦 배달왕'],
];

export function awards(state) {
  return AWARDS.map(([key, label]) => {
    const value = Math.max(0, ...Object.values(state.stats).map(s => s[key]));
    const ids = value > 0 ? Object.keys(state.stats).filter(id => state.stats[id][key] === value) : [];
    return { key, label, value, ids };
  });
}
