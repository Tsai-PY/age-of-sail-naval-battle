import { SeaStateId, ShipClassId } from '../game/types';
import { AdmiralId } from './admirals';
import { CampaignPort, MapCircleZone } from './types';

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
  subtitle: string;
  defaultAdmiral: AdmiralId;
  defaultSeaState: SeaStateId;
  ports: CampaignPort[];
  islands: MapCircleZone[];
  shoals: MapCircleZone[];
  fleets: ScenarioFleetDef[];
}

export const BUILTIN_SCENARIOS: CampaignScenario[] = [
  {
    id: 'caribbean-pirates',
    name: '加勒比海盜爭霸',
    subtitle: '皇家海軍 vs 黑鬍子海盜艦隊（3v3 均衡海圖與商船線）',
    defaultAdmiral: 'blackbeard',
    defaultSeaState: 'tradeWinds',
    ports: [
      { id: 'port-a', name: '皇家港 (我方)', team: 'player', x: 145, y: 245, supply: 80 },
      { id: 'port-b', name: '金斯敦港 (我方)', team: 'player', x: 585, y: 315, supply: 65 },
      { id: 'port-c', name: '拿騷自由港 (中立)', team: 'neutral', x: 430, y: 118, supply: 55 },
      { id: 'port-d', name: '托爾圖加港 (敵方)', team: 'enemy', x: 855, y: 168, supply: 80 },
    ],
    islands: [
      { id: 'isl-1', name: '牙買加西島', x: 245, y: 185, radius: 52 },
      { id: 'isl-2', name: '中海珊瑚礁島', x: 510, y: 240, radius: 56 },
      { id: 'isl-3', name: '巴哈馬北島', x: 410, y: 78, radius: 38 },
      { id: 'isl-4', name: '聖多明哥南岬', x: 765, y: 420, radius: 54 },
    ],
    shoals: [
      { id: 'sh-1', name: '西礁淺灘', x: 355, y: 365, radius: 54 },
      { id: 'sh-2', name: '白沙淺灘', x: 575, y: 460, radius: 58 },
      { id: 'sh-3', name: '東北暗礁帶', x: 720, y: 215, radius: 46 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '我方第一艦隊',
        team: 'player',
        x: 225,
        y: 335,
        ships: [
          { name: '皇家旗艦・勝利號', shipClass: 'large', isFlagship: true },
          { name: '無畏號', shipClass: 'medium' },
        ],
      },
      {
        id: 'pf-2',
        name: '我方第二艦隊',
        team: 'player',
        x: 540,
        y: 410,
        ships: [
          { name: '勇氣號', shipClass: 'medium' },
          { name: '獵鷹號', shipClass: 'small' },
        ],
      },
      {
        id: 'pf-3',
        name: '我方快速巡邏隊',
        team: 'player',
        x: 345,
        y: 515,
        ships: [
          { name: '疾風號', shipClass: 'small' },
          { name: '海燕號', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '敵方主力艦隊',
        team: 'enemy',
        x: 725,
        y: 285,
        ships: [
          { name: '海盜旗艦・安妮女王復仇號', shipClass: 'large', isFlagship: true },
          { name: '血帆號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-2',
        name: '敵方南方艦隊',
        team: 'enemy',
        x: 825,
        y: 510,
        ships: [
          { name: '黑珍珠號', shipClass: 'medium' },
          { name: '暗影號', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-3',
        name: '敵方北方突擊隊',
        team: 'enemy',
        x: 560,
        y: 120,
        ships: [
          { name: '掠奪者號', shipClass: 'medium' },
          { name: '海蛇號', shipClass: 'small' },
        ],
      },
    ],
  },
  {
    id: 'trafalgar-1805',
    name: '特拉法加海戰（1805）',
    subtitle: '重裝主力戰列艦正面決戰，強勁季風與納爾遜獵殺旗艦戰術',
    defaultAdmiral: 'nelson',
    defaultSeaState: 'caribbeanGale',
    ports: [
      { id: 'port-a', name: '直布羅陀港 (我方)', team: 'player', x: 130, y: 495, supply: 85 },
      { id: 'port-b', name: '里斯本前哨 (我方)', team: 'player', x: 155, y: 155, supply: 70 },
      { id: 'port-c', name: '丹吉爾港 (中立)', team: 'neutral', x: 495, y: 550, supply: 60 },
      { id: 'port-d', name: '加的斯要塞 (敵方)', team: 'enemy', x: 860, y: 270, supply: 90 },
    ],
    islands: [
      { id: 'isl-1', name: '特拉法加岬', x: 745, y: 160, radius: 52 },
      { id: 'isl-2', name: '西海礁島', x: 350, y: 315, radius: 42 },
    ],
    shoals: [
      { id: 'sh-1', name: '特拉法加淺灘', x: 760, y: 340, radius: 60 },
      { id: 'sh-2', name: '海峽暗礁', x: 470, y: 420, radius: 50 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '縱隊主力・勝利號分隊',
        team: 'player',
        x: 255,
        y: 260,
        ships: [
          { name: '旗艦・勝利號', shipClass: 'large', isFlagship: true },
          { name: '魯莽號', shipClass: 'large' },
        ],
      },
      {
        id: 'pf-2',
        name: '下風縱隊・皇家君主號',
        team: 'player',
        x: 275,
        y: 440,
        ships: [
          { name: '皇家君主號', shipClass: 'large' },
          { name: '貝爾艾爾號', shipClass: 'medium' },
        ],
      },
      {
        id: 'ef-1',
        name: '聯合艦隊中軍 (旗艦)',
        team: 'enemy',
        x: 685,
        y: 250,
        ships: [
          { name: '旗艦・布森托爾號', shipClass: 'large', isFlagship: true },
          { name: '聖三一號', shipClass: 'large' },
        ],
      },
      {
        id: 'ef-2',
        name: '聯合艦隊後衛',
        team: 'enemy',
        x: 695,
        y: 455,
        ships: [
          { name: '阿斯圖里亞斯親王號', shipClass: 'large' },
          { name: '聖安娜號', shipClass: 'medium' },
        ],
      },
    ],
  },
  {
    id: 'spanish-armada-1588',
    name: '西班牙無敵艦隊（1588）',
    subtitle: '靈活輕快艦隊以小博大，對抗梅迪納公爵龐大重裝戰列艦編隊',
    defaultAdmiral: 'medina',
    defaultSeaState: 'stormSwell',
    ports: [
      { id: 'port-a', name: '普利茅斯港 (我方)', team: 'player', x: 185, y: 120, supply: 85 },
      { id: 'port-b', name: '多佛爾港 (我方)', team: 'player', x: 765, y: 115, supply: 75 },
      { id: 'port-c', name: '加萊港 (中立)', team: 'neutral', x: 830, y: 470, supply: 60 },
      { id: 'port-d', name: '拉科魯尼亞補給點 (敵方)', team: 'enemy', x: 165, y: 525, supply: 85 },
    ],
    islands: [
      { id: 'isl-1', name: '懷特島', x: 490, y: 145, radius: 44 },
      { id: 'isl-2', name: '海峽群島', x: 465, y: 495, radius: 48 },
    ],
    shoals: [
      { id: 'sh-1', name: '佛蘭德斯大淺灘', x: 720, y: 335, radius: 66 },
      { id: 'sh-2', name: '多佛爾暗礁', x: 615, y: 245, radius: 48 },
    ],
    fleets: [
      {
        id: 'pf-1',
        name: '德雷克快速分隊 (旗艦)',
        team: 'player',
        x: 275,
        y: 230,
        ships: [
          { name: '旗艦・復仇號', shipClass: 'medium', isFlagship: true },
          { name: '金鹿號', shipClass: 'small' },
          { name: '燕子號', shipClass: 'small' },
        ],
      },
      {
        id: 'pf-2',
        name: '海峽攔截輕隊',
        team: 'player',
        x: 645,
        y: 195,
        ships: [
          { name: '勝利女神號', shipClass: 'medium' },
          { name: '海鷹號', shipClass: 'small' },
        ],
      },
      {
        id: 'ef-1',
        name: '無敵艦隊核心 (旗艦)',
        team: 'enemy',
        x: 335,
        y: 445,
        ships: [
          { name: '旗艦・聖馬丁號', shipClass: 'large', isFlagship: true },
          { name: '聖馬特奧號', shipClass: 'large' },
        ],
      },
      {
        id: 'ef-2',
        name: '無敵艦隊右翼',
        team: 'enemy',
        x: 565,
        y: 410,
        ships: [
          { name: '聖胡安號', shipClass: 'large' },
          { name: '羅薩里奧號', shipClass: 'medium' },
        ],
      },
    ],
  },
];
