import { SeaStateId, ShipClassId } from '../game/types';
import { AdmiralId } from './admirals';
import {
  CampaignPort,
  DeepChannelPath,
  LandPolygon,
  MapCircleZone,
  MapLabel,
  ReefHazard,
} from './types';

export interface ScenarioFleetDef {
  id: string;
  name: string;
  team: 'player' | 'enemy';
  x: number;
  y: number;
  ships: { name: string; shipClass: ShipClassId; isFlagship?: boolean }[];
}

export interface CampaignScenario {
  id: string;
  name: string;
  shortName: string;
  subtitle: string;
  scaleText: string;
  defaultAdmiral: AdmiralId;
  defaultSeaState: SeaStateId;
  defaultWindDirDeg: number;
  landPolygons: LandPolygon[];
  channels: DeepChannelPath[];
  mapLabels: MapLabel[];
  ports: CampaignPort[];
  islands: MapCircleZone[];
  shoals: MapCircleZone[];
  reefs: ReefHazard[];
  fleets: ScenarioFleetDef[];
}

function makePort(
  id: string,
  name: string,
  team: 'player' | 'enemy' | 'neutral',
  x: number,
  y: number,
  isFort = false,
  supply = 80
): CampaignPort {
  return {
    id,
    name,
    team,
    x,
    y,
    isFort,
    supply,
    garrison: team === 'neutral' ? 35 : isFort ? 95 : 55,
    fortFirepower: isFort ? 18 : 8,
    captureProgress: 0,
    berthCapacity: isFort ? 4 : 2,
    stabilizeUntilMinutes: 0,
  };
}

/**
 * Chapter 21.2 (v1.2) — Five Detailed Historical Campaign Maps (Fig 4 - Fig 8)
 */
export const BUILTIN_SCENARIOS: CampaignScenario[] = [
  // =========================================================================
  // 1. 圖 4：西班牙無敵艦隊之戰 (1588 — English Channel)
  // =========================================================================
  {
    id: 'spanish-armada-1588',
    name: '西班牙無敵艦隊之戰（1588）',
    shortName: '無敵艦隊 1588',
    subtitle: '英吉利海峽主水道推進，防範古德溫淺灘與法蘭德斯沙洲，攻佔敦克爾克要塞',
    scaleText: '0 — 約 50 — 100 km',
    defaultAdmiral: 'medina',
    defaultSeaState: 'caribbeanGale',
    defaultWindDirDeg: 58, // Southwest wind blowing NE
    landPolygons: [
      {
        id: 'england',
        name: '英格蘭 ENGLAND',
        points: [
          [0, 0],
          [1000, 0],
          [1000, 145],
          [855, 165],
          [750, 195],
          [620, 215],
          [530, 210],
          [420, 230],
          [320, 255],
          [220, 248],
          [130, 275],
          [0, 290],
        ],
      },
      {
        id: 'france',
        name: '法蘭西 FRANCE',
        points: [
          [0, 500],
          [145, 505],
          [245, 485],
          [355, 425],
          [445, 470],
          [560, 495],
          [660, 460],
          [780, 395],
          [905, 345],
          [1000, 325],
          [1000, 640],
          [0, 640],
        ],
      },
      {
        id: 'isle-of-wight',
        name: '懷特島 Isle of Wight',
        points: [
          [465, 250],
          [530, 245],
          [545, 268],
          [485, 276],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-eng',
        label: '英吉利海峽深水主航道',
        points: [
          [40, 390],
          [240, 378],
          [450, 368],
          [660, 345],
          [815, 275],
          [960, 215],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-eng', text: '英格蘭 ENGLAND', x: 380, y: 78, kind: 'land' },
      { id: 'lb-fra', text: '法蘭西 FRANCE', x: 330, y: 585, kind: 'land' },
      { id: 'lb-fla', text: '法蘭德斯 FLANDERS', x: 895, y: 425, kind: 'land' },
      { id: 'lb-bri', text: '布列塔尼 Brittany', x: 420, y: 530, kind: 'land' },
      { id: 'lb-atl', text: '大西洋 ATLANTIC', x: 68, y: 345, kind: 'sea' },
      { id: 'lb-ec', text: '英吉利海峽 ENGLISH CHANNEL', x: 405, y: 350, kind: 'sea' },
    ],
    ports: [
      makePort('p-plymouth', '普利茅斯 Plymouth', 'player', 195, 248, false, 88),
      makePort('p-portsmouth', '朴茨茅斯 Portsmouth', 'player', 525, 212, false, 80),
      makePort('p-dover', '多佛 Dover', 'player', 795, 185, false, 78),
      makePort('p-calais', '加萊 Calais', 'enemy', 782, 395, false, 75),
      makePort('p-dunkirk', '敦克爾克 Dunkirk', 'enemy', 880, 352, true, 92),
      makePort('p-brest', '布雷斯特 Brest', 'neutral', 130, 505, false, 65),
      makePort('p-cherbourg', '瑟堡 Cherbourg', 'neutral', 368, 428, false, 60),
      makePort('p-lehavre', '勒阿弗爾 Le Havre', 'neutral', 595, 488, false, 60),
    ],
    islands: [],
    shoals: [
      { id: 'sh-goodwin', name: '古德溫淺灘 Goodwin Sands', x: 840, y: 245, radius: 52 },
      { id: 'sh-flanders', name: '法蘭德斯沙洲', x: 815, y: 350, radius: 44 },
      { id: 'sh-plym', name: '近岸淺灘', x: 245, y: 282, radius: 38 },
      { id: 'sh-havre', name: '塞納近岸淺灘', x: 635, y: 445, radius: 42 },
    ],
    reefs: [
      { id: 'rf-eddy', name: '艾迪斯通礁', x: 165, y: 315, radius: 22 },
      { id: 'rf-casq', name: '卡斯克礁', x: 305, y: 428, radius: 22 },
      { id: 'rf-dunk', name: '沙洲暗礁', x: 755, y: 365, radius: 20 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '英艦隊 (旗艦)',
        team: 'player',
        x: 245,
        y: 308,
        ships: [
          { name: '旗艦・皇家方舟號', shipClass: 'large', isFlagship: true },
          { name: '復仇號', shipClass: 'medium' },
          { name: '勝利女神號', shipClass: 'small' },
        ],
      },
      {
        id: 'pf-2',
        name: '英艦隊二 (海峽攔截)',
        team: 'player',
        x: 590,
        y: 288,
        ships: [
          { name: '金鹿號', shipClass: 'medium' },
          { name: '燕子號', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '無敵艦隊 (旗艦)',
        team: 'enemy',
        x: 155,
        y: 418,
        ships: [
          { name: '旗艦・聖馬丁號', shipClass: 'large', isFlagship: true },
          { name: '聖馬特奧號', shipClass: 'large' },
        ],
      },
      {
        id: 'ef-2',
        name: '西艦隊二',
        team: 'enemy',
        x: 245,
        y: 400,
        ships: [
          { name: '聖胡安號', shipClass: 'large' },
          { name: '羅薩里奧號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-3',
        name: '西艦隊三 (前鋒)',
        team: 'enemy',
        x: 725,
        y: 325,
        ships: [
          { name: '聖菲利普號', shipClass: 'medium' },
          { name: '帕爾馬護衛艦', shipClass: 'small' },
        ],
      },
    ],
  },

  // =========================================================================
  // 2. 圖 5：特拉法加海戰 (1805 — Cape Trafalgar)
  // =========================================================================
  {
    id: 'trafalgar-1805',
    name: '特拉法加海戰（1805）',
    shortName: '特拉法加 1805',
    subtitle: '開闊大西洋雙縱隊切陣對決，納爾遜獵殺旗艦、搶佔上風處與海峽封鎖',
    scaleText: '0 — 約 25 — 50 km',
    defaultAdmiral: 'nelson',
    defaultSeaState: 'tradeWinds',
    defaultWindDirDeg: 132, // Light WNW wind blowing SE
    landPolygons: [
      {
        id: 'spain',
        name: '西班牙 SPAIN',
        points: [
          [420, 0],
          [1000, 0],
          [1000, 365],
          [855, 395],
          [750, 445],
          [670, 425],
          [610, 360],
          [535, 255],
          [505, 165],
          [455, 115],
        ],
      },
      {
        id: 'morocco',
        name: '摩洛哥 MOROCCO',
        points: [
          [495, 640],
          [565, 570],
          [740, 540],
          [945, 505],
          [1000, 495],
          [1000, 640],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-strait',
        label: '往直布羅陀海峽深水航道',
        points: [
          [120, 445],
          [380, 455],
          [600, 480],
          [795, 485],
          [960, 450],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-sp', text: '西班牙 SPAIN', x: 755, y: 120, kind: 'land' },
      { id: 'lb-mo', text: '摩洛哥 MOROCCO', x: 660, y: 610, kind: 'land' },
      { id: 'lb-atl2', text: '大西洋 ATLANTIC', x: 185, y: 300, kind: 'sea' },
      { id: 'lb-gib', text: '直布羅陀海峽 Strait of Gibraltar', x: 870, y: 472, kind: 'sea' },
    ],
    ports: [
      makePort('p-gibraltar', '直布羅陀 Gibraltar', 'player', 835, 392, true, 90),
      makePort('p-cadiz', '加的斯 Cádiz', 'enemy', 525, 222, true, 92),
      makePort('p-huelva', '韋爾瓦 Huelva', 'neutral', 435, 130, false, 65),
      makePort('p-sanlucar', '桑盧卡爾 Sanlúcar', 'neutral', 475, 178, false, 60),
      makePort('p-tarifa', '塔里法 Tarifa', 'neutral', 715, 445, false, 60),
      makePort('p-tangier', '丹吉爾 Tangier', 'neutral', 625, 565, false, 65),
    ],
    islands: [],
    shoals: [
      { id: 'sh-cadiz', name: '加的斯灣淺灘', x: 470, y: 270, radius: 42 },
      { id: 'sh-traf', name: '特拉法加角淺水', x: 600, y: 410, radius: 44 },
    ],
    reefs: [
      { id: 'rf-traf', name: '角外暗礁', x: 565, y: 448, radius: 22 },
      { id: 'rf-strait', name: '海峽暗礁', x: 755, y: 468, radius: 18 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '英上風縱隊 (納爾遜旗艦)',
        team: 'player',
        x: 285,
        y: 268,
        ships: [
          { name: '旗艦・勝利號', shipClass: 'large', isFlagship: true },
          { name: '魯莽號', shipClass: 'large' },
          { name: '海神號', shipClass: 'medium' },
        ],
      },
      {
        id: 'pf-2',
        name: '英下風縱隊 (柯林伍德)',
        team: 'player',
        x: 305,
        y: 392,
        ships: [
          { name: '皇家君主號', shipClass: 'large' },
          { name: '貝爾艾爾號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-1',
        name: '法西聯合艦隊 (旗艦)',
        team: 'enemy',
        x: 425,
        y: 318,
        ships: [
          { name: '旗艦・布森托爾號', shipClass: 'large', isFlagship: true },
          { name: '聖三一號', shipClass: 'large' },
        ],
      },
      {
        id: 'ef-2',
        name: '聯合艦隊前衛',
        team: 'enemy',
        x: 415,
        y: 205,
        ships: [
          { name: '福米達布爾號', shipClass: 'large' },
          { name: '無畏號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-3',
        name: '聯合艦隊後衛',
        team: 'enemy',
        x: 420,
        y: 415,
        ships: [
          { name: '阿斯圖里亞斯親王號', shipClass: 'large' },
          { name: '聖安娜號', shipClass: 'medium' },
        ],
      },
    ],
  },

  // =========================================================================
  // 3. 圖 6：基伯龍灣海戰 (1759 — Quiberon Bay)
  // =========================================================================
  {
    id: 'quiberon-bay-1759',
    name: '基伯龍灣海戰（1759）',
    shortName: '基伯龍灣 1759',
    subtitle: '五圖中最險惡水文：暗礁沙洲密布、強風追擊，善用吃水淺巡防艦誘敵觸礁',
    scaleText: '0 — 約 15 — 30 km',
    defaultAdmiral: 'medina',
    defaultSeaState: 'stormSwell',
    defaultWindDirDeg: 118, // Strong WNW gale
    landPolygons: [
      {
        id: 'brittany',
        name: '布列塔尼 BRITTANY',
        points: [
          [0, 0],
          [1000, 0],
          [1000, 385],
          [870, 350],
          [750, 290],
          [715, 220],
          [660, 225],
          [595, 280],
          [555, 360],
          [520, 345],
          [495, 225],
          [340, 215],
          [190, 170],
          [95, 195],
          [0, 185],
        ],
      },
      {
        id: 'belle-ile',
        name: '貝爾島 Belle-Île',
        points: [
          [265, 450],
          [370, 445],
          [395, 488],
          [310, 510],
          [255, 480],
        ],
      },
      {
        id: 'groix',
        name: '格魯瓦島 Groix',
        points: [
          [155, 278],
          [225, 272],
          [235, 305],
          [165, 308],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-quib1',
        label: '深水航道（繞島入灣）',
        points: [
          [80, 340],
          [270, 340],
          [450, 360],
          [465, 445],
          [575, 455],
          [655, 385],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-br', text: '布列塔尼 BRITTANY (法國)', x: 465, y: 82, kind: 'land' },
      { id: 'lb-qb', text: '基伯龍灣 QUIBERON BAY', x: 430, y: 520, kind: 'sea' },
      { id: 'lb-atl3', text: '大西洋 ATLANTIC', x: 185, y: 440, kind: 'sea' },
    ],
    ports: [
      makePort('p-houat', '英軍前進錨地 (烏阿島)', 'player', 585, 425, false, 70),
      makePort('p-lorient', '洛里昂 Lorient', 'enemy', 155, 185, true, 88),
      makePort('p-quiberon', '基伯龍 Quiberon', 'enemy', 535, 362, true, 85),
      makePort('p-vannes', '瓦訥 Vannes', 'enemy', 725, 222, false, 75),
      makePort('p-croisic', '勒克魯瓦西克 Le Croisic', 'neutral', 875, 348, false, 60),
      makePort('p-stnazaire', '聖納澤爾 Saint-Nazaire', 'neutral', 945, 365, false, 65),
    ],
    islands: [
      { id: 'isl-yeu', name: '耶烏島 Île d\'Yeu', x: 815, y: 540, radius: 28 },
    ],
    shoals: [
      { id: 'sh-lor', name: '洛里昂外海淺灘', x: 295, y: 265, radius: 46 },
      { id: 'sh-bay', name: '島間淺灘', x: 695, y: 440, radius: 52 },
      { id: 'sh-loire', name: '河口淺灘', x: 830, y: 385, radius: 44 },
    ],
    reefs: [
      { id: 'rf-four', name: '富爾礁 Four', x: 435, y: 358, radius: 22 },
      { id: 'rf-card', name: '紅衣主教礁 Cardinals', x: 525, y: 528, radius: 24 },
      { id: 'rf-houat', name: '埃迪克暗礁', x: 725, y: 478, radius: 20 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '英艦隊 (霍克旗艦)',
        team: 'player',
        x: 280,
        y: 335,
        ships: [
          { name: '旗艦・皇家喬治號', shipClass: 'large', isFlagship: true },
          { name: '托貝號', shipClass: 'medium' },
          { name: '羅徹斯特巡防艦', shipClass: 'small' },
        ],
      },
      {
        id: 'pf-2',
        name: '英巡防艦隊',
        team: 'player',
        x: 385,
        y: 445,
        ships: [
          { name: '女僕巡防艦', shipClass: 'small' },
          { name: '天鵝快艇', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '法艦隊 (旗艦)',
        team: 'enemy',
        x: 625,
        y: 330,
        ships: [
          { name: '旗艦・太陽王號', shipClass: 'large', isFlagship: true },
          { name: '英雄號', shipClass: 'large' },
        ],
      },
      {
        id: 'ef-2',
        name: '法艦隊二',
        team: 'enemy',
        x: 735,
        y: 298,
        ships: [
          { name: '猛虎號', shipClass: 'medium' },
          { name: '微風號', shipClass: 'small' },
        ],
      },
    ],
  },

  // =========================================================================
  // 4. 圖 7：加勒比海盜清剿戰 (黑鬍子時代 1718)
  // =========================================================================
  {
    id: 'caribbean-pirates',
    name: '加勒比海盜清剿戰（1718）',
    shortName: '加勒比黑鬍子',
    subtitle: '巴哈馬淺灘、佛羅里達礁湖與商船航線交織，清剿黑鬍子與拿騷海盜據點',
    scaleText: '0 — 約 400 — 800 km',
    defaultAdmiral: 'blackbeard',
    defaultSeaState: 'tradeWinds',
    defaultWindDirDeg: 245, // Northeast Trade Winds blowing SW
    landPolygons: [
      {
        id: 'north-america',
        name: '北美東岸 NORTH AMERICA',
        points: [
          [0, 0],
          [560, 0],
          [540, 85],
          [475, 135],
          [430, 210],
          [415, 315],
          [385, 345],
          [340, 295],
          [280, 220],
          [160, 230],
          [0, 240],
        ],
      },
      {
        id: 'cuba',
        name: '古巴 CUBA',
        points: [
          [165, 385],
          [315, 382],
          [445, 428],
          [480, 470],
          [375, 478],
          [255, 448],
          [155, 422],
        ],
      },
      {
        id: 'jamaica',
        name: '牙買加 Jamaica',
        points: [
          [350, 525],
          [450, 522],
          [465, 558],
          [365, 562],
        ],
      },
      {
        id: 'hispaniola',
        name: '伊斯帕尼奧拉 Hispaniola',
        points: [
          [565, 442],
          [715, 435],
          [745, 490],
          [640, 512],
          [555, 488],
        ],
      },
      {
        id: 'puerto-rico',
        name: '波多黎各 Puerto Rico',
        points: [
          [780, 438],
          [855, 436],
          [860, 468],
          [782, 470],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-carib',
        label: '商船深水航線',
        points: [
          [485, 175],
          [505, 345],
          [535, 455],
          [485, 535],
          [665, 545],
          [835, 495],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-na', text: '北美東岸 NORTH AMERICA', x: 225, y: 72, kind: 'land' },
      { id: 'lb-bah', text: '巴哈馬 Bahamas', x: 595, y: 185, kind: 'sea' },
      { id: 'lb-atl4', text: '大西洋 ATLANTIC', x: 760, y: 215, kind: 'sea' },
      { id: 'lb-car', text: '加勒比海 CARIBBEAN SEA', x: 565, y: 590, kind: 'sea' },
    ],
    ports: [
      makePort('p-charleston', '查爾斯頓 Charleston', 'player', 495, 128, false, 85),
      makePort('p-portroyal', '皇家港 Port Royal', 'player', 405, 536, false, 85),
      makePort('p-nassau', '拿騷 Nassau', 'enemy', 562, 265, true, 90),
      makePort('p-ocracoke', '奧克拉科克 Ocracoke', 'enemy', 552, 92, false, 70),
      makePort('p-tortuga', '托爾圖加 Tortuga', 'enemy', 595, 438, false, 78),
      makePort('p-havana', '哈瓦那 Havana', 'neutral', 280, 392, false, 72),
      makePort('p-sanjuan', '聖胡安 San Juan', 'neutral', 815, 438, false, 68),
    ],
    islands: [],
    shoals: [
      { id: 'sh-bahama', name: '巴哈馬淺灘台地', x: 525, y: 295, radius: 48 },
      { id: 'sh-florida', name: '佛羅里達礁湖', x: 435, y: 345, radius: 42 },
      { id: 'sh-windward', name: '風向海峽淺灘', x: 520, y: 465, radius: 36 },
    ],
    reefs: [
      { id: 'rf-keys', name: '佛羅里達暗礁', x: 455, y: 355, radius: 20 },
      { id: 'rf-bah', name: '拿騷暗礁', x: 598, y: 308, radius: 20 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '皇家海軍艦隊 (旗艦)',
        team: 'player',
        x: 455,
        y: 222,
        ships: [
          { name: '皇家旗艦・勝利號', shipClass: 'large', isFlagship: true },
          { name: '珍珠號巡防艦', shipClass: 'medium' },
          { name: '萊姆快艇', shipClass: 'small' },
        ],
      },
      {
        id: 'pf-2',
        name: '皇家海軍二隊',
        team: 'player',
        x: 495,
        y: 510,
        ships: [
          { name: '勇氣號', shipClass: 'medium' },
          { name: '獵鷹號', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '海盜艦隊 (黑鬍子旗艦)',
        team: 'enemy',
        x: 635,
        y: 282,
        ships: [
          { name: '旗艦・安妮女王復仇號', shipClass: 'large', isFlagship: true },
          { name: '冒險號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-2',
        name: '海盜艦隊二',
        team: 'enemy',
        x: 695,
        y: 515,
        ships: [
          { name: '血帆號', shipClass: 'medium' },
          { name: '黑影快艇', shipClass: 'small' },
        ],
      },
    ],
  },

  // =========================================================================
  // 5. 圖 8：胡安·德·富卡海峽 (Straits of Juan de Fuca)
  // =========================================================================
  {
    id: 'juan-de-fuca',
    name: '胡安·德·富卡海峽',
    shortName: '胡安德富卡海峽',
    subtitle: '溫哥華島與華盛頓州狹長咽喉水道正面交鋒，搶奪中段安吉利斯港與要塞',
    scaleText: '0 — 約 25 — 50 km',
    defaultAdmiral: 'jones',
    defaultSeaState: 'caribbeanGale',
    defaultWindDirDeg: 92, // West inflow along strait axis
    landPolygons: [
      {
        id: 'vancouver-island',
        name: '溫哥華島 VANCOUVER ISLAND',
        points: [
          [0, 0],
          [1000, 0],
          [1000, 125],
          [845, 195],
          [750, 215],
          [645, 228],
          [495, 208],
          [320, 215],
          [165, 222],
          [55, 205],
          [0, 165],
        ],
      },
      {
        id: 'washington',
        name: '華盛頓州 WASHINGTON',
        points: [
          [0, 465],
          [135, 455],
          [265, 478],
          [420, 462],
          [580, 452],
          [735, 458],
          [825, 420],
          [875, 475],
          [870, 640],
          [0, 640],
        ],
      },
      {
        id: 'san-juan',
        name: '普吉特灣東岸',
        points: [
          [945, 145],
          [1000, 130],
          [1000, 640],
          [915, 640],
          [920, 410],
          [950, 285],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-jdf',
        label: '深水主航道（海峽軸向）',
        points: [
          [20, 328],
          [240, 322],
          [480, 318],
          [720, 305],
          [875, 270],
          [915, 385],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-vi', text: '溫哥華島 VANCOUVER ISLAND (北岸)', x: 420, y: 98, kind: 'land' },
      { id: 'lb-wa', text: '華盛頓州 WASHINGTON (南岸)', x: 410, y: 565, kind: 'land' },
      { id: 'lb-pac', text: '太平洋 PACIFIC', x: 75, y: 345, kind: 'sea' },
      { id: 'lb-st', text: '胡安·德·富卡海峽 STRAIT OF JUAN DE FUCA', x: 455, y: 315, kind: 'sea' },
    ],
    ports: [
      makePort('p-victoria', '維多利亞 Victoria', 'player', 735, 218, true, 88),
      makePort('p-sooke', '蘇克 Sooke', 'player', 562, 222, false, 76),
      makePort('p-townsend', '湯森港 Port Townsend', 'enemy', 798, 425, true, 88),
      makePort('p-neahbay', '尼灣 Neah Bay', 'enemy', 200, 455, false, 74),
      makePort('p-angeles', '安吉利斯港 Port Angeles', 'neutral', 525, 452, false, 72),
    ],
    islands: [],
    shoals: [
      { id: 'sh-north', name: '北岸近岸淺灘', x: 390, y: 242, radius: 42 },
      { id: 'sh-hein', name: '海恩淺灘 Hein Bank', x: 790, y: 312, radius: 40 },
      { id: 'sh-dungeness', name: '鄧傑內斯沙嘴淺灘', x: 675, y: 415, radius: 42 },
      { id: 'sh-south', name: '南岸近岸淺灘', x: 405, y: 418, radius: 38 },
    ],
    reefs: [
      { id: 'rf-flattery', name: '塔圖什島暗礁', x: 295, y: 278, radius: 22 },
      { id: 'rf-racerocks', name: '競賽岩 Race Rocks', x: 695, y: 268, radius: 20 },
      { id: 'rf-southreef', name: '南岸暗礁', x: 580, y: 420, radius: 18 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '我方艦隊 (旗艦)',
        team: 'player',
        x: 208,
        y: 302,
        ships: [
          { name: '旗艦・維多利亞號', shipClass: 'large', isFlagship: true },
          { name: '北風巡防艦', shipClass: 'medium' },
        ],
      },
      {
        id: 'pf-2',
        name: '我方艦隊二',
        team: 'player',
        x: 635,
        y: 282,
        ships: [
          { name: '蘇克護衛艦', shipClass: 'medium' },
          { name: '海峽快艇', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '敵方艦隊 (旗艦)',
        team: 'enemy',
        x: 342,
        y: 378,
        ships: [
          { name: '旗艦・奧林匹亞號', shipClass: 'large', isFlagship: true },
          { name: '太平洋戰艦', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-2',
        name: '敵方艦隊二',
        team: 'enemy',
        x: 755,
        y: 365,
        ships: [
          { name: '湯森砲艦', shipClass: 'medium' },
          { name: '暗影艇', shipClass: 'small' },
        ],
      },
    ],
  },
];
