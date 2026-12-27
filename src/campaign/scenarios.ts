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
  mapImage?: string;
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
 * Chapter 21.2 (v1.2) — Five Detailed Historical Campaign Maps (1000 × 706 calibrated to high-res charts)
 */
export const BUILTIN_SCENARIOS: CampaignScenario[] = [
  // =========================================================================
  // 1. 西班牙無敵艦隊之戰 (1588 — English Channel)
  // =========================================================================
  {
    id: 'spanish-armada-1588',
    name: '西班牙無敵艦隊之戰（1588）',
    shortName: '無敵艦隊 1588',
    subtitle: '英吉利海峽主水道推進，防範古德溫淺灘與法蘭德斯沙洲，攻佔敦克爾克要塞',
    scaleText: '0 — 約 50 — 100 km',
    mapImage: './maps/spanish-armada-1588.jpg',
    defaultAdmiral: 'medina',
    defaultSeaState: 'caribbeanGale',
    defaultWindDirDeg: 58,
    landPolygons: [
      {
        id: 'england',
        name: '英格蘭 ENGLAND',
        points: [
          [0, 0],
          [1000, 0],
          [1000, 120],
          [885, 155],
          [842, 158],
          [765, 172],
          [690, 178],
          [625, 180],
          [542, 182],
          [460, 175],
          [395, 185],
          [310, 185],
          [270, 202],
          [210, 192],
          [166, 200],
          [100, 175],
          [40, 172],
          [0, 155],
        ],
      },
      {
        id: 'france',
        name: '法蘭西 FRANCE',
        points: [
          [0, 505],
          [75, 495],
          [118, 498],
          [185, 505],
          [250, 515],
          [300, 530],
          [345, 500],
          [372, 430],
          [397, 422],
          [428, 448],
          [455, 502],
          [535, 490],
          [630, 450],
          [720, 408],
          [790, 368],
          [823, 331],
          [910, 286],
          [1000, 255],
          [1000, 706],
          [0, 706],
        ],
      },
      {
        id: 'isle-of-wight',
        name: '懷特島 Isle of Wight',
        points: [
          [458, 225],
          [512, 216],
          [546, 230],
          [505, 248],
          [465, 240],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-eng',
        label: '英吉利海峽深水主航道',
        points: [
          [35, 360],
          [220, 335],
          [450, 305],
          [680, 275],
          [845, 250],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-eng', text: '英格蘭 ENGLAND', x: 370, y: 92, kind: 'land' },
      { id: 'lb-fra', text: '法蘭西 FRANCE', x: 295, y: 620, kind: 'land' },
      { id: 'lb-fla', text: '法蘭德斯 FLANDERS', x: 930, y: 350, kind: 'land' },
      { id: 'lb-atl', text: '大西洋 ATLANTIC', x: 68, y: 280, kind: 'sea' },
      { id: 'lb-ec', text: '英吉利海峽 ENGLISH CHANNEL', x: 350, y: 325, kind: 'sea' },
    ],
    ports: [
      makePort('p-plymouth', '普利茅斯 Plymouth', 'player', 166, 200, false, 88),
      makePort('p-portsmouth', '朴茨茅斯 Portsmouth', 'player', 542, 182, false, 80),
      makePort('p-dover', '多佛 Dover', 'player', 842, 158, false, 78),
      makePort('p-calais', '加萊 Calais', 'enemy', 823, 331, false, 75),
      makePort('p-dunkirk', '敦克爾克 Dunkirk', 'enemy', 910, 286, true, 92),
      makePort('p-brest', '布雷斯特 Brest', 'neutral', 118, 498, false, 65),
      makePort('p-cherbourg', '瑟堡 Cherbourg', 'neutral', 397, 422, false, 60),
      makePort('p-lehavre', '勒阿弗爾 Le Havre', 'neutral', 630, 450, false, 60),
    ],
    islands: [],
    shoals: [
      { id: 'sh-goodwin', name: '古德溫淺灘 Goodwin Sands', x: 872, y: 215, radius: 42 },
      { id: 'sh-flanders', name: '法蘭德斯沙洲', x: 855, y: 310, radius: 36 },
      { id: 'sh-plym', name: '近岸淺灘', x: 205, y: 232, radius: 36 },
      { id: 'sh-solent', name: '索倫特水道淺灘', x: 525, y: 212, radius: 32 },
      { id: 'sh-havre', name: '塞納近岸淺灘', x: 655, y: 405, radius: 44 },
    ],
    reefs: [
      { id: 'rf-eddy', name: '艾迪斯通礁', x: 128, y: 264, radius: 18 },
      { id: 'rf-casq', name: '卡斯克礁', x: 320, y: 408, radius: 18 },
      { id: 'rf-calais', name: '加萊外暗礁', x: 718, y: 340, radius: 18 },
      { id: 'rf-dunk', name: '敦克爾克暗礁', x: 832, y: 265, radius: 18 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '英艦隊 (旗艦)',
        team: 'player',
        x: 232,
        y: 260,
        ships: [
          { name: '旗艦・皇家方舟號', shipClass: 'large', isFlagship: true },
          { name: '復仇號', shipClass: 'medium' },
          { name: '勝利女神號', shipClass: 'small' },
        ],
      },
      {
        id: 'pf-2',
        name: '英艦隊二',
        team: 'player',
        x: 602,
        y: 240,
        ships: [
          { name: '金鹿號', shipClass: 'medium' },
          { name: '燕子號', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '無敵艦隊 (旗艦)',
        team: 'enemy',
        x: 128,
        y: 396,
        ships: [
          { name: '旗艦・聖馬丁號', shipClass: 'large', isFlagship: true },
          { name: '聖馬特奧號', shipClass: 'large' },
        ],
      },
      {
        id: 'ef-2',
        name: '西艦隊二',
        team: 'enemy',
        x: 215,
        y: 376,
        ships: [
          { name: '聖胡安號', shipClass: 'large' },
          { name: '羅薩里奧號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-3',
        name: '西艦隊三',
        team: 'enemy',
        x: 755,
        y: 280,
        ships: [
          { name: '聖菲利普號', shipClass: 'medium' },
          { name: '帕爾馬護衛艦', shipClass: 'small' },
        ],
      },
    ],
  },

  // =========================================================================
  // 2. 特拉法加海戰 (1805 — Cape Trafalgar)
  // =========================================================================
  {
    id: 'trafalgar-1805',
    name: '特拉法加海戰（1805）',
    shortName: '特拉法加 1805',
    subtitle: '開闊大西洋雙縱隊切陣對決，納爾遜獵殺旗艦、搶佔上風處與海峽封鎖',
    scaleText: '0 — 約 25 — 50 km',
    mapImage: './maps/trafalgar-1805.jpg',
    defaultAdmiral: 'nelson',
    defaultSeaState: 'tradeWinds',
    defaultWindDirDeg: 132,
    landPolygons: [
      {
        id: 'spain',
        name: '西班牙 SPAIN',
        points: [
          [312, 0],
          [1000, 0],
          [1000, 255],
          [910, 285],
          [844, 320],
          [785, 365],
          [718, 378],
          [652, 368],
          [608, 342],
          [568, 295],
          [523, 188],
          [475, 158],
          [425, 134],
          [365, 65],
        ],
      },
      {
        id: 'morocco',
        name: '摩洛哥 MOROCCO',
        points: [
          [435, 706],
          [495, 675],
          [568, 645],
          [631, 591],
          [725, 552],
          [855, 525],
          [1000, 492],
          [1000, 706],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-strait',
        label: '往直布羅陀海峽深水航道',
        points: [
          [95, 400],
          [280, 382],
          [470, 378],
          [665, 398],
          [945, 418],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-sp', text: '西班牙 SPAIN', x: 770, y: 112, kind: 'land' },
      { id: 'lb-mo', text: '摩洛哥 MOROCCO', x: 540, y: 655, kind: 'land' },
      { id: 'lb-atl2', text: '大西洋 ATLANTIC', x: 185, y: 265, kind: 'sea' },
      { id: 'lb-gib', text: '直布羅陀海峽 Strait of Gibraltar', x: 870, y: 438, kind: 'sea' },
    ],
    ports: [
      makePort('p-gibraltar', '直布羅陀 Gibraltar', 'player', 844, 320, true, 90),
      makePort('p-cadiz', '加的斯 Cádiz', 'enemy', 523, 188, true, 92),
      makePort('p-huelva', '韋爾瓦 Huelva', 'neutral', 425, 134, false, 65),
      makePort('p-sanlucar', '桑盧卡爾 Sanlúcar', 'neutral', 475, 158, false, 60),
      makePort('p-tarifa', '塔里法 Tarifa', 'neutral', 718, 378, false, 60),
      makePort('p-tangier', '丹吉爾 Tangier', 'neutral', 631, 591, false, 65),
    ],
    islands: [],
    shoals: [
      { id: 'sh-cadiz', name: '加的斯灣淺灘', x: 492, y: 232, radius: 36 },
      { id: 'sh-traf', name: '特拉法加角淺水', x: 602, y: 360, radius: 42 },
      { id: 'sh-strait', name: '海峽淺灘', x: 832, y: 385, radius: 36 },
    ],
    reefs: [
      { id: 'rf-cadiz', name: '加的斯暗礁', x: 482, y: 234, radius: 16 },
      { id: 'rf-traf', name: '角外暗礁', x: 571, y: 390, radius: 18 },
      { id: 'rf-strait', name: '海峽暗礁', x: 755, y: 418, radius: 18 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '英上風縱隊 (納爾遜旗艦)',
        team: 'player',
        x: 300,
        y: 226,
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
        x: 320,
        y: 342,
        ships: [
          { name: '皇家君主號', shipClass: 'large' },
          { name: '貝爾艾爾號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-1',
        name: '法西聯合艦隊 (旗艦)',
        team: 'enemy',
        x: 438,
        y: 266,
        ships: [
          { name: '旗艦・布森托爾號', shipClass: 'large', isFlagship: true },
          { name: '聖三一號', shipClass: 'large' },
        ],
      },
      {
        id: 'ef-2',
        name: '聯合艦隊前衛',
        team: 'enemy',
        x: 418,
        y: 178,
        ships: [
          { name: '福米達布爾號', shipClass: 'large' },
          { name: '無畏號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-3',
        name: '聯合艦隊後衛',
        team: 'enemy',
        x: 416,
        y: 354,
        ships: [
          { name: '阿斯圖里亞斯親王號', shipClass: 'large' },
          { name: '聖安娜號', shipClass: 'medium' },
        ],
      },
    ],
  },

  // =========================================================================
  // 3. 基伯龍灣海戰 (1759 — Quiberon Bay)
  // =========================================================================
  {
    id: 'quiberon-bay-1759',
    name: '基伯龍灣海戰（1759）',
    shortName: '基伯龍灣 1759',
    subtitle: '五圖中最險惡水文：暗礁沙洲密布、強風追擊，善用吃水淺巡防艦誘敵觸礁',
    scaleText: '0 — 約 15 — 30 km',
    mapImage: './maps/quiberon-bay-1759.jpg',
    defaultAdmiral: 'medina',
    defaultSeaState: 'stormSwell',
    defaultWindDirDeg: 118,
    landPolygons: [
      {
        id: 'brittany',
        name: '布列塔尼 BRITTANY',
        points: [
          [0, 0],
          [1000, 0],
          [1000, 362],
          [938, 360],
          [872, 352],
          [822, 295],
          [785, 222],
          [718, 198],
          [670, 192],
          [630, 235],
          [595, 212],
          [568, 265],
          [532, 378],
          [505, 342],
          [488, 245],
          [462, 175],
          [385, 180],
          [335, 160],
          [270, 188],
          [158, 168],
          [95, 148],
          [0, 145],
        ],
      },
      {
        id: 'groix',
        name: '格魯瓦島 Groix',
        points: [
          [125, 268],
          [195, 258],
          [230, 285],
          [190, 322],
          [135, 288],
        ],
      },
      {
        id: 'belle-ile',
        name: '貝爾島 Belle-Île',
        points: [
          [230, 455],
          [295, 442],
          [358, 485],
          [370, 512],
          [295, 532],
          [250, 492],
        ],
      },
      {
        id: 'houat',
        name: '烏阿島 Houat',
        points: [
          [555, 445],
          [610, 442],
          [615, 472],
          [560, 475],
        ],
      },
      {
        id: 'yeu',
        name: '耶烏島 Île d\'Yeu',
        points: [
          [755, 525],
          [848, 518],
          [872, 542],
          [818, 568],
          [758, 548],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-quib1',
        label: '深水航道（繞島入灣）',
        points: [
          [75, 380],
          [275, 365],
          [455, 332],
          [645, 305],
          [735, 255],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-br', text: '布列塔尼 BRITTANY (法國)', x: 450, y: 92, kind: 'land' },
      { id: 'lb-qb', text: '基伯龍灣 QUIBERON BAY', x: 405, y: 525, kind: 'sea' },
      { id: 'lb-atl3', text: '大西洋 ATLANTIC', x: 175, y: 440, kind: 'sea' },
    ],
    ports: [
      makePort('p-houat', '英軍前進錨地 (烏阿島)', 'player', 581, 442, false, 70),
      makePort('p-lorient', '洛里昂 Lorient', 'enemy', 158, 168, true, 88),
      makePort('p-quiberon', '基伯龍 Quiberon', 'enemy', 532, 378, true, 85),
      makePort('p-vannes', '瓦訥 Vannes', 'enemy', 718, 198, false, 75),
      makePort('p-croisic', '勒克魯瓦西克 Le Croisic', 'neutral', 872, 352, false, 60),
      makePort('p-stnazaire', '聖納澤爾 Saint-Nazaire', 'neutral', 938, 360, false, 65),
    ],
    islands: [],
    shoals: [
      { id: 'sh-lor', name: '洛里昂外海淺灘', x: 265, y: 232, radius: 42 },
      { id: 'sh-quib', name: '灣內淺灘', x: 458, y: 425, radius: 46 },
      { id: 'sh-bay', name: '島間淺灘', x: 705, y: 448, radius: 52 },
      { id: 'sh-loire', name: '河口淺灘', x: 835, y: 368, radius: 40 },
    ],
    reefs: [
      { id: 'rf-four', name: '富爾礁 Four', x: 426, y: 360, radius: 18 },
      { id: 'rf-west', name: '西側暗礁', x: 358, y: 388, radius: 18 },
      { id: 'rf-bay', name: '灣內暗礁', x: 620, y: 388, radius: 18 },
      { id: 'rf-card', name: '紅衣主教礁 Cardinals', x: 522, y: 544, radius: 20 },
      { id: 'rf-hoedic', name: '埃迪克暗礁', x: 718, y: 495, radius: 18 },
      { id: 'rf-east', name: '東岸暗礁', x: 795, y: 272, radius: 16 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '英艦隊 (霍克旗艦)',
        team: 'player',
        x: 262,
        y: 336,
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
        x: 388,
        y: 440,
        ships: [
          { name: '女僕巡防艦', shipClass: 'small' },
          { name: '天鵝快艇', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '法艦隊 (旗艦)',
        team: 'enemy',
        x: 640,
        y: 315,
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
        y: 256,
        ships: [
          { name: '猛虎號', shipClass: 'medium' },
          { name: '微風號', shipClass: 'small' },
        ],
      },
    ],
  },

  // =========================================================================
  // 4. 加勒比海盜清剿戰 (黑鬍子時代 1718)
  // =========================================================================
  {
    id: 'caribbean-pirates',
    name: '加勒比海盜清剿戰（1718）',
    shortName: '加勒比黑鬍子',
    subtitle: '巴哈馬淺灘、佛羅里達礁湖與商船航線交織，清剿黑鬍子與拿騷海盜據點',
    scaleText: '0 — 約 400 — 800 km',
    mapImage: './maps/caribbean-pirates.jpg',
    defaultAdmiral: 'blackbeard',
    defaultSeaState: 'tradeWinds',
    defaultWindDirDeg: 245,
    landPolygons: [
      {
        id: 'north-america',
        name: '北美東岸 NORTH AMERICA',
        points: [
          [0, 0],
          [600, 0],
          [562, 122],
          [495, 144],
          [452, 248],
          [412, 385],
          [385, 402],
          [358, 348],
          [320, 275],
          [225, 235],
          [125, 212],
          [0, 192],
        ],
      },
      {
        id: 'cuba',
        name: '古巴 CUBA',
        points: [
          [135, 425],
          [225, 418],
          [335, 442],
          [455, 485],
          [472, 515],
          [358, 522],
          [225, 522],
          [155, 495],
        ],
      },
      {
        id: 'jamaica',
        name: '牙買加 Jamaica',
        points: [
          [345, 590],
          [420, 582],
          [462, 608],
          [405, 622],
          [352, 612],
        ],
      },
      {
        id: 'hispaniola',
        name: '伊斯帕尼奧拉 Hispaniola',
        points: [
          [552, 455],
          [635, 448],
          [718, 478],
          [678, 518],
          [608, 525],
          [552, 488],
        ],
      },
      {
        id: 'puerto-rico',
        name: '波多黎各 Puerto Rico',
        points: [
          [728, 455],
          [822, 452],
          [842, 478],
          [775, 482],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-carib',
        label: '商船深水航線',
        points: [
          [568, 132],
          [582, 225],
          [545, 355],
          [498, 448],
          [448, 535],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-na', text: '北美東岸 NORTH AMERICA', x: 235, y: 92, kind: 'land' },
      { id: 'lb-bah', text: '巴哈馬 Bahamas', x: 602, y: 185, kind: 'sea' },
      { id: 'lb-atl4', text: '大西洋 ATLANTIC', x: 755, y: 205, kind: 'sea' },
      { id: 'lb-car', text: '加勒比海 CARIBBEAN SEA', x: 552, y: 650, kind: 'sea' },
    ],
    ports: [
      makePort('p-charleston', '查爾斯頓 Charleston', 'player', 495, 144, false, 85),
      makePort('p-portroyal', '皇家港 Port Royal', 'player', 398, 588, false, 85),
      makePort('p-nassau', '拿騷 Nassau', 'enemy', 552, 265, true, 90),
      makePort('p-ocracoke', '奧克拉科克 Ocracoke', 'enemy', 562, 122, false, 70),
      makePort('p-tortuga', '托爾圖加 Tortuga', 'enemy', 582, 444, false, 78),
      makePort('p-havana', '哈瓦那 Havana', 'neutral', 265, 424, false, 72),
      makePort('p-sanjuan', '聖胡安 San Juan', 'neutral', 795, 452, false, 68),
    ],
    islands: [],
    shoals: [
      { id: 'sh-bahama', name: '巴哈馬淺灘台地', x: 512, y: 285, radius: 46 },
      { id: 'sh-florida', name: '佛羅里達礁湖', x: 430, y: 395, radius: 38 },
      { id: 'sh-windward', name: '島間淺灘', x: 662, y: 438, radius: 42 },
    ],
    reefs: [
      { id: 'rf-keys', name: '佛羅里達礁', x: 466, y: 338, radius: 18 },
      { id: 'rf-bah', name: '巴哈馬暗礁', x: 602, y: 318, radius: 16 },
      { id: 'rf-east', name: '波多黎各暗礁', x: 718, y: 410, radius: 18 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '皇家海軍艦隊 (旗艦)',
        team: 'player',
        x: 448,
        y: 206,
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
        x: 488,
        y: 558,
        ships: [
          { name: '勇氣號', shipClass: 'medium' },
          { name: '獵鷹號', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '海盜艦隊 (黑鬍子旗艦)',
        team: 'enemy',
        x: 642,
        y: 294,
        ships: [
          { name: '旗艦・安妮女王復仇號', shipClass: 'large', isFlagship: true },
          { name: '冒險號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-2',
        name: '海盜艦隊二',
        team: 'enemy',
        x: 680,
        y: 518,
        ships: [
          { name: '血帆號', shipClass: 'medium' },
          { name: '黑影快艇', shipClass: 'small' },
        ],
      },
    ],
  },

  // =========================================================================
  // 5. 胡安·德·富卡海峽 (Straits of Juan de Fuca)
  // =========================================================================
  {
    id: 'juan-de-fuca',
    name: '胡安·德·富卡海峽',
    shortName: '胡安德富卡海峽',
    subtitle: '溫哥華島與華盛頓州狹長咽喉水道正面交鋒，搶奪中段安吉利斯港與要塞',
    scaleText: '0 — 約 25 — 50 km',
    mapImage: './maps/juan-de-fuca.jpg',
    defaultAdmiral: 'jones',
    defaultSeaState: 'caribbeanGale',
    defaultWindDirDeg: 92,
    landPolygons: [
      {
        id: 'vancouver-island',
        name: '溫哥華島 VANCOUVER ISLAND',
        points: [
          [0, 0],
          [1000, 0],
          [1000, 132],
          [875, 200],
          [785, 222],
          [738, 240],
          [658, 242],
          [566, 248],
          [462, 248],
          [322, 235],
          [168, 238],
          [68, 215],
          [0, 182],
        ],
      },
      {
        id: 'washington',
        name: '華盛頓州 WASHINGTON',
        points: [
          [0, 502],
          [125, 495],
          [221, 490],
          [335, 498],
          [448, 478],
          [528, 478],
          [645, 478],
          [735, 455],
          [798, 456],
          [862, 560],
          [870, 706],
          [0, 706],
        ],
      },
      {
        id: 'puget-east',
        name: '普吉特灣東岸',
        points: [
          [985, 275],
          [1000, 268],
          [1000, 706],
          [882, 706],
          [875, 442],
          [935, 320],
        ],
      },
    ],
    channels: [
      {
        id: 'ch-jdf',
        label: '深水主航道（海峽軸向）',
        points: [
          [52, 368],
          [260, 362],
          [490, 355],
          [715, 332],
          [855, 260],
        ],
      },
    ],
    mapLabels: [
      { id: 'lb-vi', text: '溫哥華島 VANCOUVER ISLAND (北岸)', x: 405, y: 112, kind: 'land' },
      { id: 'lb-wa', text: '華盛頓州 WASHINGTON (南岸)', x: 350, y: 625, kind: 'land' },
      { id: 'lb-pac', text: '太平洋 PACIFIC', x: 105, y: 365, kind: 'sea' },
      { id: 'lb-st', text: '胡安·德·富卡海峽 STRAIT OF JUAN DE FUCA', x: 455, y: 345, kind: 'sea' },
    ],
    ports: [
      makePort('p-victoria', '維多利亞 Victoria', 'player', 738, 240, true, 88),
      makePort('p-sooke', '蘇克 Sooke', 'player', 566, 248, false, 76),
      makePort('p-townsend', '湯森港 Port Townsend', 'enemy', 798, 456, true, 88),
      makePort('p-neahbay', '尼灣 Neah Bay', 'enemy', 221, 490, false, 74),
      makePort('p-angeles', '安吉利斯港 Port Angeles', 'neutral', 528, 478, false, 72),
    ],
    islands: [],
    shoals: [
      { id: 'sh-north', name: '北岸近岸淺灘', x: 425, y: 276, radius: 42 },
      { id: 'sh-hein', name: '海恩淺灘 Hein Bank', x: 815, y: 316, radius: 38 },
      { id: 'sh-dungeness', name: '鄧傑內斯沙嘴淺灘', x: 682, y: 434, radius: 42 },
      { id: 'sh-south', name: '南岸近岸淺灘', x: 505, y: 432, radius: 42 },
    ],
    reefs: [
      { id: 'rf-flattery', name: '塔圖什島暗礁', x: 316, y: 282, radius: 18 },
      { id: 'rf-racerocks', name: '競賽岩 Race Rocks', x: 698, y: 290, radius: 18 },
      { id: 'rf-southreef', name: '南岸暗礁', x: 584, y: 444, radius: 18 },
      { id: 'rf-admiralty', name: '阿德米勒爾蒂暗礁', x: 835, y: 398, radius: 16 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '我方艦隊 (旗艦)',
        team: 'player',
        x: 220,
        y: 334,
        ships: [
          { name: '旗艦・維多利亞號', shipClass: 'large', isFlagship: true },
          { name: '北風巡防艦', shipClass: 'medium' },
        ],
      },
      {
        id: 'pf-2',
        name: '我方艦隊二',
        team: 'player',
        x: 642,
        y: 294,
        ships: [
          { name: '蘇克護衛艦', shipClass: 'medium' },
          { name: '海峽快艇', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '敵方艦隊 (旗艦)',
        team: 'enemy',
        x: 352,
        y: 420,
        ships: [
          { name: '旗艦・奧林匹亞號', shipClass: 'large', isFlagship: true },
          { name: '太平洋戰艦', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-2',
        name: '敵方艦隊二',
        team: 'enemy',
        x: 758,
        y: 384,
        ships: [
          { name: '湯森砲艦', shipClass: 'medium' },
          { name: '暗影艇', shipClass: 'small' },
        ],
      },
    ],
  },
];
