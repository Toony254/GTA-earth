import type { PoiData } from './types';
import { getLocale } from './ui/i18n';

const messages = {
  init: ['Initializing graphics and physics…', '正在初始化图形和物理引擎…'],
  initError: ['Could not initialize the game engine.', '游戏引擎初始化失败。'],
  load: ['Loading map and elevation for {0}…', '正在加载{0}的地图和高程…'],
  localUnavailable: ['The local map index is unavailable or does not cover this location.', '本地地图索引不可用，或未覆盖此地点。'],
  invalidPack: ['Could not open this district. Choose a valid GTA: EARTH JSON pack.', '无法打开街区。请选择有效的 GTA: EARTH JSON 数据包。'],
  welcome: ['Welcome to {0}', '欢迎来到{0}'],
  delivered: ['{0} delivered', '已送达：{0}'],
  repaired: ['Vehicle repaired and wanted level cleared', '载具已修理，通缉状态已解除'],
  entered: ['Entered {0}', '已进入{0}'],
  rob: ['Press [E] to take the loot', '按 [E] 获取战利品'],
  exit: ['Press [E] to exit to the street', '按 [E] 返回街道'],
  enterVehicle: ['Press [F] to enter {0}', '按 [F] 进入{0}'],
  takeVehicle: ['Press [F] to take over {0}', '按 [F] 接管{0}'],
  garage: ['Press [E] at {0} to repair and clear wanted level', '按 [E] 在{0}修理载具并解除通缉'],
  poi: ['Press [E] to enter {0}', '按 [E] 进入{0}'],
  greet: ['Press [G] to greet a pedestrian', '按 [G] 问候行人'],
  greeting: ['Pedestrian: Hello!', '行人：你好！'],
  directions: ['Pedestrian: {0} is that way.', '行人：{0}在那边。'],
  bankReward: ['Bank vault cleared · +{0}', '已取得金库现金 · +{0}'],
  policeReward: ['Armory cleared · +{0} and ammo', '已取得军械库物资 · +{0} 和弹药'],
  shopReward: ['Register emptied · +{0}', '已取得收银机现金 · +{0}'],
  streetToken: ['OSM coordinates ({0}, {1}) · Add a Mapillary token in the city menu to view street photos', 'OSM 坐标（{0}, {1}）· 在城市菜单添加 Mapillary 令牌即可查看街景照片'],
  streetImage: ['Mapillary street photo #{0}', 'Mapillary 街景照片 #{0}'],
  streetMissing: ['No street photos found at ({0}, {1})', '在（{0}, {1}）未找到街景照片'],
} as const;

export function gameText(key: keyof typeof messages, ...values: string[]): string {
  return messages[key][getLocale() === 'zh-CN' ? 1 : 0].replace(/\{(\d+)\}/g, (_, index) => values[Number(index)] ?? '');
}

const poiKinds = {
  bank: ['Bank', '银行'], shop: ['Shop', '商店'], police: ['Police station', '警察局'],
  garage: ['Garage', '修理厂'], hospital: ['Hospital', '医院'], aeroway: ['Airfield', '机场'],
} as const;
const fictionalPoiNames: Record<string, string> = {
  'Metro Reserve Bank': '都会储备银行', '24/7 Neon Mart': '霓虹便利店',
  'Central Precinct': '中央警区', 'Pay & Spray Custom': '喷漆修理厂',
  'Neon Corner Store': '霓虹街角便利店', 'Downtown Reserve Bank': '市中心储备银行',
  'Vice Customs Garage': '罪城改装车厂', 'Metro Police HQ': '都会警察总部',
};

export function poiDisplayName(poi: PoiData): string {
  if (poi.name === poi.kind.toUpperCase()) return poiKinds[poi.kind][getLocale() === 'zh-CN' ? 1 : 0];
  return getLocale() === 'zh-CN' ? fictionalPoiNames[poi.name] ?? poi.name : poi.name;
}
