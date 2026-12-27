export type AdmiralId =
  | 'blackbeard'
  | 'nelson'
  | 'tromp'
  | 'medina'
  | 'jones'
  | 'foote';

export interface AdmiralProfile {
  id: AdmiralId;
  name: string;
  era: string;
  styleTag: string;
  description: string;
  /** 0..1: eagerness to close in & board enemy ships */
  boardingBias: number;
  /** 0..1: priority weight for targeting enemy flagship */
  flagshipFocus: number;
  /** 0..1: higher = retreats/returns to port earlier when damaged */
  caution: number;
  /** Preferred tactical broadside distance in meters */
  preferredRange: number;
  /** Multiplier on strategic detection & pursuit radius */
  detectMult: number;
  /** 0..1: aggressiveness in engaging equal/stronger fleets */
  aggression: number;
}

/**
 * Chapter 16 (P1-2) — Six Admiral AI Personalities
 * All differences are purely parameterized here, reusing the same AI engine.
 */
export const ADMIRAL_PROFILES: Record<AdmiralId, AdmiralProfile> = {
  blackbeard: {
    id: 'blackbeard',
    name: '黑鬍子・愛德華蒂奇',
    era: '1718',
    styleTag: '登船狂徒',
    description: '極度偏好貼近接舷登船俘獲敵艦，悍不畏死。',
    boardingBias: 0.92,
    flagshipFocus: 0.55,
    caution: 0.22,
    preferredRange: 48,
    detectMult: 1.15,
    aggression: 0.88,
  },
  nelson: {
    id: 'nelson',
    name: '霍雷肖・納爾遜',
    era: '1805',
    styleTag: '旗艦獵手',
    description: '鎖定並強攻敵方旗艦，近中距離致命齊射。',
    boardingBias: 0.4,
    flagshipFocus: 0.96,
    caution: 0.28,
    preferredRange: 64,
    detectMult: 1.22,
    aggression: 0.9,
  },
  tromp: {
    id: 'tromp',
    name: '馬騰・特龍普',
    era: '1639',
    styleTag: '砲戰大師',
    description: '擅長保持中距離側舷砲擊陣形，穩健消耗敵艦。',
    boardingBias: 0.25,
    flagshipFocus: 0.65,
    caution: 0.45,
    preferredRange: 88,
    detectMult: 1.05,
    aggression: 0.72,
  },
  medina: {
    id: 'medina',
    name: '梅迪納-西多尼亞公爵',
    era: '1588',
    styleTag: '謹慎防禦',
    description: '重視保全主力艦隊，受損較早回港維修並偏好遠距交戰。',
    boardingBias: 0.18,
    flagshipFocus: 0.45,
    caution: 0.78,
    preferredRange: 98,
    detectMult: 0.92,
    aggression: 0.52,
  },
  jones: {
    id: 'jones',
    name: '約翰・保羅・瓊斯',
    era: '1779',
    styleTag: '瘋狂追擊',
    description: '索敵範圍極廣且追擊積極，絕不輕言撤退。',
    boardingBias: 0.75,
    flagshipFocus: 0.78,
    caution: 0.16,
    preferredRange: 56,
    detectMult: 1.38,
    aggression: 0.94,
  },
  foote: {
    id: 'foote',
    name: '索爾・福特',
    era: '傳奇',
    styleTag: '全能提督',
    description: '均衡結合砲擊、獵殺旗艦與登船戰術的虛構名將。',
    boardingBias: 0.58,
    flagshipFocus: 0.72,
    caution: 0.36,
    preferredRange: 74,
    detectMult: 1.15,
    aggression: 0.8,
  },
};

export const ADMIRAL_LIST: AdmiralId[] = [
  'blackbeard',
  'nelson',
  'tromp',
  'medina',
  'jones',
  'foote',
];
