// 1) Firebase 콘솔 → 프로젝트 설정 → 내 앱(웹) → SDK 설정의 firebaseConfig 값을 아래에 붙여넣으세요.
// 2) databaseURL이 꼭 들어 있어야 해요 (Realtime Database 주소).
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDRQfs9VAxfoVe8PdQj9xInQZigyWzDTQU',
  authDomain: 'event1-30087.firebaseapp.com',
  databaseURL: 'https://event1-30087-default-rtdb.firebaseio.com',
  projectId: 'event1-30087',
  appId: '1:492318874820:web:0b0bed81ccedf7f15d7d91',
};

// 로컬 개발/테스트용: 주소에 ?emu=1 이 있으면 Firebase 에뮬레이터에 붙어요.
export const USE_EMULATOR = typeof location !== 'undefined' && new URLSearchParams(location.search).get('emu') === '1';
export const EMULATOR_CONFIG = {
  apiKey: 'demo-key', authDomain: 'demo-fortress.firebaseapp.com', projectId: 'demo-fortress',
  databaseURL: 'http://127.0.0.1:9000/?ns=demo-fortress-default-rtdb', appId: 'demo',
};

export function firebaseConfig() {
  return USE_EMULATOR ? EMULATOR_CONFIG : FIREBASE_CONFIG;
}

export function isConfigured() {
  return USE_EMULATOR || !FIREBASE_CONFIG.apiKey.includes('PASTE');
}
