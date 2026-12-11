const EDGES = [
  ['F_duck', 'mine'], ['F_hamster', 'mine'], ['F_squid', 'mine'],
  ['F_duck', 'tA'], ['F_squid', 'tA'],
  ['F_duck', 'tB'], ['F_hamster', 'tB'],
  ['F_squid', 'tC'], ['F_hamster', 'tC'],
];

const ADJ = {};
for (const [a, b] of EDGES) {
  (ADJ[a] ||= []).push(b);
  (ADJ[b] ||= []).push(a);
}

export function neighbors(loc) {
  return ADJ[loc] ? [...ADJ[loc]] : [];
}

export function canMove(from, to) {
  return !!ADJ[from] && ADJ[from].includes(to);
}
