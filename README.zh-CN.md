# GTA: EARTH

[English](README.md)

GTA: EARTH 是一款开源浏览器沙盒游戏，将 OpenStreetMap 街区转换为可游玩的 3D 街道。你可以在真实地点驾车或飞行，探索程序生成的建筑内部，并躲避不断升级的警方追捕。游戏用 Three.js WebGPU 和 TSL 渲染，支持回退到 WebGL2，并使用 Rapier3D WASM 进行物理模拟。

## 快速开始

安装 Node.js 22.13 或更高版本及 npm，然后在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

在支持 WebGPU 或 WebGL2 的桌面浏览器中打开 <http://127.0.0.1:5173>。游戏默认使用英文。按 **Tab** 打开菜单，选择 **简体中文**。浏览器会记住你的语言设置。

## 在线地图

游戏从**摩纳哥 · 波尔蒂耶**（Monaco · Portier）开始，向公共 Overpass 服务请求真实地图几何数据，并尝试从 Mapzen Terrain Tiles 获取数字高程数据（DEM）。按 **Tab** 可以选择预设地点，或输入 `纬度, 经度`，例如苏黎世的 `47.3769, 8.5417`。按地名搜索需要可选的本地 SQLite 索引。[Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) · [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)

如果地图加载失败或当前区域没有可用数据，游戏会提供**重试联网**及下文所列的离线选项。如果地图已加载、高程数据不可用，提示还会提供**在无高程数据的情况下继续**。此时仍使用真实地图，地面为平地，桥梁和隧道的高度由游戏估算。

## 离线地图

按 **Tab** 打开菜单，选择**离线地图**。这些模式仍需要通过本地服务器或可访问的网站加载游戏文件。

| 选项 | 使用方式 |
| --- | --- |
| **试玩虚构街区** | 游戏自带的程序生成街区，无需外部地图请求。在游戏地址后加上 `?district=offline` 可直接进入。 |
| **使用本地 SQLite 地图** | 在已导入 OSM 索引的主机上运行游戏，所选地点须在索引覆盖范围内。在游戏地址后加上 `?map=local` 可在启动时尝试读取本地索引。参见[本地 SQLite 配置](docs/hosting.md#serve-a-local-sqlite-index)。 |
| **下载摩纳哥街区** → **导入已下载的街区** | 在可以访问游戏站点时保存摩纳哥 JSON，再选择已保存的文件。该文件包含波尔蒂耶的真实 OpenStreetMap 几何数据和高程，导入时无需连接远程地图服务。参见[街区数据指南](world-assets/README.md#monaco--portier)。 |

## 部署

```sh
npm run build
npm run preview
```

打开 <http://127.0.0.1:4173> 预览构建。将 `dist/` 发布到 HTTPS 静态站点后，即可使用在线地图、内置虚构街区，以及摩纳哥 JSON 的下载和导入。本地 SQLite 地图和地名搜索需要 Node 服务器及已导入的索引。GitHub Pages 与本地配置步骤见[部署指南](docs/hosting.md)。

## 操作

| 按键 | 操作 |
| --- | --- |
| `WASD` | 步行、驾驶或飞行。步行时按住 `Shift` 冲刺。 |
| `Space` | 跳跃、拉手刹或让飞行器上升。 |
| `左 Shift` / `左 Ctrl` | 让飞行器下降。 |
| 鼠标 / 方向键 | 瞄准或调整视角。点击游戏画面可锁定鼠标。 |
| 鼠标左键 / `1`–`4` | 开火或攻击 / 切换拳头、手枪、冲锋枪或火箭筒。 |
| `F` / `E` | 进入或离开载具 / 与建筑或室内设施互动。 |
| `G` | 向附近的行人打招呼；他们会挥手回应，或指向附近的地标。 |
| `Tab` | 打开菜单，选择地图、载具、天气、时间和语言。 |
| `V` / `M` | 打开可选的街景照片预览 / 开关声音。 |

## 时间与天气

时间和天气默认均为**自动**。游戏内一昼夜约为现实中的 20 分钟。HUD 显示游戏时间；太阳和阴影随时间移动，入暮后路灯和建筑窗户逐渐亮起。天气会在晴天、阴天与雨天之间循环，云量、雾和雨势逐步变化；停雨后路面不会立刻变干。

按 **Tab** 可独立设置时间（白天、日落或夜晚）和天气（晴天、阴天或雨天），也可以单独恢复为**自动**。在线与离线街区均可使用。太阳方位按街区纬度和近似春秋分模型计算；时间和天气是游戏内模拟，不是当地实时状况。

## 覆盖范围与数据署名

- 游戏一次加载一个街区，范围约为所选地点周围 580 米。道路、建筑和兴趣点取决于数据来源及当地覆盖情况。公共服务有使用限制。高程覆盖范围和质量因地点而异。
- 街景优先采用 OSM 提供的路面、车道、人行道和过街点标签；缺少标签时，按规则补充细节。近处建筑会显示窗户、饰边和商铺门面；行人和载具使用原创动画模型，并按距离调整细节。建筑外观、室内和未标注的街道设施并非由实拍街景重建。道路尺寸、桥梁高度及坡度仍是面向游戏的估算。
- 沥青与人行道材质使用四张随游戏发布的 512 像素 WebP 色彩贴图和法线贴图，改编自 Poly Haven 的 [Asphalt Track](https://polyhaven.com/a/asphalt_track) 与 [Concrete Pavement](https://polyhaven.com/a/concrete_pavement)，均为 [CC0](https://polyhaven.com/license)。
- 地图数据 © OpenStreetMap 贡献者，按开放数据库许可证（ODbL）提供。高程使用 Mapzen Terrain Tiles，遵循各地区数据源的条款。可选的 Mapillary 街景照片预览需要令牌和网络连接。[OpenStreetMap 版权与许可](https://www.openstreetmap.org/copyright) · [高程数据署名与许可](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) · [街区数据指南](world-assets/README.md)
- 软件采用 MIT 许可证。[许可证](LICENSE)
