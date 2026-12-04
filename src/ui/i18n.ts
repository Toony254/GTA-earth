import type { VehicleKind } from '../types';

export type Locale = 'en' | 'zh-CN';
const STORAGE_KEY = 'gta-earth-locale';

const messages = {
  documentTitle: ['GTA: EARTH — Any-City Open-World WebGPU Sandbox', 'GTA：地球 — 全球城市开放世界 WebGPU 沙盒'],
  gameName: ['GTA: EARTH', 'GTA：地球'],
  demoDistrict: ['Fictional District', '虚构街区'],
  loadingWorld: ['Loading world…', '正在加载世界…'],
  attribution: ['© OpenStreetMap contributors', '© OpenStreetMap 贡献者'],
  cityMenu: ['City / Menu [Tab]', '城市菜单 [Tab]'],
  cityMenuTitle: ['Change city or open sandbox menu (Tab)', '切换城市或打开沙盒菜单（Tab）'],
  cityDialog: ['GTA: EARTH · ANY-CITY SANDBOX', 'GTA：地球 · 全球城市沙盒'],
  close: ['Close', '关闭'],
  street: ['Street View [V]', '街景 [V]'],
  streetTitle: ['Inspect street view (V)', '查看街景（V）'],
  streetPhoto: ['Street view photo', '街景照片'],
  mute: ['Mute audio (M)', '静音（M）'],
  unmute: ['Unmute audio (M)', '取消静音（M）'],
  language: ['Interface language', '界面语言'],
  health: ['HP', '生命'],
  armor: ['ARM', '护甲'],
  north: ['N ▲', '北 ▲'],
  wanted: ['Wanted level: {count} out of 5', '通缉等级：{count} / 5'],
  move: ['Move / Drive', '移动 / 驾驶'],
  jump: ['Jump / Drift / Ascend', '跳跃 / 漂移 / 爬升'],
  sprint: ['Sprint / Descend', '冲刺 / 下降'],
  vehicleAction: ['Enter / Take Vehicle', '上车 / 劫车'],
  buildingAction: ['Enter / Rob Building', '进入 / 抢劫建筑'],
  greetAction: ['Greet', '问候行人'],
  clickKey: ['Click', '点击'],
  aim: ['Aim & Fire', '瞄准与射击'],
  weapons: ['Weapons', '切换武器'],
  menuAction: ['City & Spawn', '城市与生成菜单'],
  controls: ['Controls', '操作说明'],
  wasted: ['WASTED', '阵亡'],
  respawn: ['Respawning at city center…', '即将在市中心重生…'],
  buildingCity: ['BUILDING CITY', '正在构建城市'],
  initializing: ['Initializing WebGPU & Physics…', '正在初始化 WebGPU 与物理引擎…'],
  loading: ['Loading…', '正在加载…'],
  placeSearch: ['Enter coordinates (latitude, longitude) or a local place name', '输入坐标（纬度、经度）或本地地名'],
  placePlaceholder: ['35.6595, 139.7004 or Monte-Carlo', '35.6595, 139.7004 或蒙特卡洛'],
  search: ['Search & Go', '搜索并前往'],
  searching: ['Searching the local OSM index…', '正在搜索本地 OSM 索引…'],
  noPlace: ['No local match. Try a featured city or enter coordinates, for example 35.6595, 139.7004.', '本地没有匹配地点。请选择推荐城市，或输入坐标，例如 35.6595, 139.7004。'],
  searchUnavailable: ['Local place index unavailable. You can still enter coordinates (e.g. 35.6595, 139.7004).', '本地地名索引不可用。仍可输入坐标，例如 35.6595, 139.7004。'],
  customPlace: ['Custom Coordinates ({coordinates})', '自定义坐标（{coordinates}）'],
  featuredCities: ['Featured World Cities', '推荐城市'],
  spawn: ['Quick Vehicle Drop (Near Player)', '在玩家附近生成载具'],
  spawnSports: ['🏎️ Sports Car', '🏎️ 跑车'],
  spawnPolice: ['🚓 Police Cruiser', '🚓 巡逻警车'],
  spawnTank: ['🛡️ Rhino Tank', '🛡️ 犀牛坦克'],
  spawnPlane: ['✈️ Strike Jet', '✈️ 攻击机'],
  spawnHelicopter: ['🚁 Attack Heli', '🚁 武装直升机'],
  timeOfDay: ['Game time', '游戏时间'],
  autoTime: ['Auto cycle', '自动昼夜'],
  weather: ['Weather', '天气'],
  autoWeather: ['Auto weather', '自动天气'],
  day: ['Day', '白天'],
  sunset: ['Sunset', '黄昏'],
  night: ['Night', '夜晚'],
  clear: ['Clear', '晴天'],
  cloudy: ['Overcast', '阴天'],
  rain: ['Rain', '雨天'],
  tokenLabel: ['Mapillary token for street photos (optional)', '街景照片所需的 Mapillary 令牌（可选）'],
  tokenPlaceholder: ['Paste Mapillary client token', '粘贴 Mapillary 客户端令牌'],
  saveToken: ['Save Token', '保存令牌'],
  tokenSaved: ['MAPILLARY TOKEN SAVED', '已保存 MAPILLARY 令牌'],
  osmOnline: ['OSM ONLINE', 'OSM 在线地图'],
  osmLocal: ['OSM LOCAL', 'OSM 本地地图'],
  osmCached: ['OSM CACHED', 'OSM 缓存地图'],
  procedural: ['FICTIONAL DEMO', '虚构街区'],
  elevation: ['DEM', 'DEM 高程'],
  buildingCount: ['{count} bldgs', '{count} 栋建筑'],
  speed: ['km/h', '公里/时'],
  altitude: ['ALT {meters} m', '高度 {meters} 米'],
  weaponFist: ['Fist', '空手'],
  weaponPistol: ['9mm Pistol', '9 毫米手枪'],
  weaponSmg: ['Micro SMG', '微型冲锋枪'],
  weaponRpg: ['RPG-7 Launcher', 'RPG-7 火箭筒'],
  offlineOptions: ['Offline Maps', '离线地图'],
  osmFailureTitle: ['Online map unavailable', '在线地图不可用'],
  osmFailureBody: ['OpenStreetMap data could not be loaded for this location. Retry online or choose a map below.', '无法加载此地点的 OpenStreetMap 数据。请重试联网，或选择下方的地图。'],
  demFailureTitle: ['Elevation data unavailable', '高程数据不可用'],
  demFailureBody: ['Elevation data could not be loaded for this location. Retry online, continue with flat terrain, or choose another map.', '无法加载此地点的高程数据。请重试联网、使用平坦地形继续，或选择另一张地图。'],
  offlineBody: ['Choose a map to play without online map services. The downloaded Monaco district is a separate file that you can import here.', '选择无需在线地图服务的地图。下载的摩纳哥街区是独立文件，可从此处导入。'],
  retryOnline: ['Retry Online', '重试联网'],
  useDemo: ['Play Fictional Demo', '试玩虚构街区'],
  useLocal: ['Use Local SQLite Map', '使用本地 SQLite 地图'],
  downloadDistrict: ['Download Monaco District', '下载摩纳哥街区'],
  importDistrict: ['Import Downloaded District', '导入已下载的街区'],
  continueFlat: ['Continue Without Elevation Data', '在无高程数据的情况下继续'],
} as const;

export type MessageKey = keyof typeof messages;

function initialLocale(): Locale {
  try {
    if (localStorage.getItem(STORAGE_KEY) === 'zh-CN') return 'zh-CN';
  } catch {
    // The UI still works when storage is unavailable.
  }
  return 'en';
}

let locale = initialLocale();
const listeners = new Set<(value: Locale) => void>();

function updateDocumentLanguage(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.title = t('documentTitle');
}

updateDocumentLanguage();

export function getLocale(): Locale {
  return locale;
}

export function setLocale(next: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Keep the language change for the current session.
  }
  if (next === locale) return;
  locale = next;
  updateDocumentLanguage();
  listeners.forEach((listener) => listener(locale));
}

export function onLocaleChange(listener: (value: Locale) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const message: string = messages[key][locale === 'zh-CN' ? 1 : 0];
  return params ? message.replace(/\{(\w+)\}/g, (token, name: string) => String(params[name] ?? token)) : message;
}

const cityNames = new Map([
  ['Monaco · Portier', '摩纳哥 · 波尔蒂耶'],
  ['Tokyo · Shibuya', '东京 · 涩谷'],
  ['New York · Midtown', '纽约 · 曼哈顿中城'],
  ['Shanghai · Lujiazui', '上海 · 陆家嘴'],
  ['Miami · Ocean Drive', '迈阿密 · 海洋大道'],
  ['Paris · Champs-Élysées', '巴黎 · 香榭丽舍'],
  ['London · Piccadilly', '伦敦 · 皮卡迪利'],
  ['Luxembourg · Ville Haute', '卢森堡 · 上城'],
]);

export function cityDisplayName(name: string): string {
  if (name === 'Offline District (Procedural Fallback)') return t('demoDistrict');
  if (locale === 'en') return name;
  const custom = /^Custom Coordinates \((.+)\)$/.exec(name);
  return custom ? t('customPlace', { coordinates: custom[1] }) : cityNames.get(name) ?? name;
}

const vehicleNames: Record<VehicleKind, readonly [string, string]> = {
  sports: ['Viper GT Sports', '蝰蛇 GT 跑车'],
  sedan: ['Metro Sedan', '都市轿车'],
  police: ['LSPD Interceptor', '洛圣都警用拦截车'],
  tank: ['Rhino Battle Tank', '犀牛主战坦克'],
  plane: ['Hydra Strike Jet', '九头蛇攻击机'],
  helicopter: ['Buzzard Chopper', '秃鹰直升机'],
};

export function vehicleDisplayName(kind: VehicleKind): string {
  return vehicleNames[kind][locale === 'zh-CN' ? 1 : 0];
}
