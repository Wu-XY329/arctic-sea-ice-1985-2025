# 1985—2025年北极海冰变化图

一个使用真实公开数据制作的交互式 Web 地图，展示 1985–2025 年北极海冰范围、五个代表年份的季节变化，以及逐年海冰年龄变化。

## GitHub Pages

发布后访问：

`https://<GitHub用户名>.github.io/arctic-sea-ice-1985-2025/`

## 在线预览

本地运行（需在项目目录下启动静态服务器，因为浏览器禁止 `file://` 直接加载数据）：

```bash
python -m http.server 8000
```

然后访问 <http://localhost:8000/>。

## 技术栈

- 纯 HTML / CSS / JavaScript，无构建步骤。
- 海冰范围和冰龄地图统一使用北极极射投影（标准纬线 70°N，Hughes 1980 椭球）显示；冰龄原始网格为 EASE-Grid North（EPSG:3408），预处理时进行最近邻分类重采样。
- 使用 [proj4js](https://github.com/proj4js/proj4js) 进行投影转换。
- SVG 渲染陆地、经纬网和海冰范围多边形。
- 原生 SVG 绘制长期趋势、五个年份的季节曲线和逐年冰龄构成图。
- 冰龄地图按年份预生成轻量 PNG，网页按需加载。

## 数据来源

| 文件 | 来源 | 说明 |
| --- | --- | --- |
| `data/extent.json` | [NSIDC Sea Ice Index, Version 4 (G02135)](https://nsidc.org/data/g02135/versions/4) | 1985–2025 年每月海冰范围（百万 km²），由官方月度 CSV 整理 |
| `data/ice/*.json` | 同一产品的 9 月海冰范围 shapefile | 已从 `EPSG:3411` 转为经纬度 GeoJSON |
| `data/seasonal/*.json` | 同一产品的月度范围 shapefile | 1985、1995、2005、2015、2025 五个年份的 1–12 月海冰范围 |
| `data/age/*.png` | [NSIDC EASE-Grid Sea Ice Age, Version 4 (NSIDC-0611)](https://nsidc.org/data/nsidc-0611/versions/4) | 1985–2025 每年 9 月 15 日前后最近一周的冰龄地图 |
| `data/age-series.json` | 同上 | 逐年 1 年冰、2 年冰、3 年冰、4 年冰、5 年以上冰的占比与面积 |
| `data/ne_110m_land.geojson` | [Natural Earth 110m](https://www.naturalearthdata.com/) | 海岸线 / 陆地轮廓 |

海冰范围引用：Fetterer, F., Knowles, K., Meier, W. N., Savoie, M., Windnagel, A. K. & Stafford, T. (2025). Sea Ice Index. NSIDC. doi:[10.7265/a98x-0f50](https://doi.org/10.7265/a98x-0f50)。

冰龄引用：Tschudi, M., Meier, W. N. & Stewart, J. S. (2019). EASE-Grid Sea Ice Age. NSIDC-0611, Version 4. doi:[10.5067/UTAV7490FEPB](https://doi.org/10.5067/UTAV7490FEPB)。2025 年使用 v4.2 扩展数据。

`data/ice/*.json` 和 `data/seasonal/*.json` 由官方月度海冰范围 shapefile 经 `shpjs` 解析，再用 `proj4` 从 `EPSG:3411` 转为经纬度后生成。`data/extent.json` 由官方月度 `N_MM_extent_v4.0.csv` 整理。

冰龄原始数据为每年一个 NetCDF，包含 52 周 × 722 × 722 的 12.5 km 网格。预处理时每年选择 9 月 15 日前后最近的一周，提取年龄分类并计算各类别面积占比；网页不直接加载原始 NetCDF。

## 目录结构

```text
.
├── index.html
├── styles.css
├── app.js
├── app-extra.js
├── vendor/proj4.js
└── data/
    ├── extent.json
    ├── ice/1985.json … 2025.json
    ├── seasonal/1985.json … 2025.json
    ├── age/1985.png … 2025.png
    ├── age-series.json
    └── ne_110m_land.geojson
```

## 地图学设计说明

- 使用北极极射投影而非 Web Mercator，避免极地面积严重失真。
- 海冰范围按 NSIDC 定义：密集度 ≥ 15% 的格网计入范围。
- 1985 年冰缘以虚线参考线呈现，当前年份以填充面呈现，便于直观对比退缩幅度。
- 季节变化选取 1985、1995、2005、2015、2025 五个年份，1–12 月全部呈现，3 月和 9 月作为通常的年度最大、最小范围。
- 冰龄使用与另外两个地图一致的圆形北极底图，色带只表示 1、2、3、4、5+ 年冰；深蓝海域另注为开放水域或密集度低于 15%。海冰年龄是依据海冰运动和卫星观测推算的估计值，不等同于冰厚。
- 色板采用低饱和海洋底色与蓝白海冰，避免彩虹色带；图例、单位、来源、年份齐全。

## Vibe Mapping 实践日志

- 使用的 AI 工具：Codex（GPT-5 内核）。
- 关键约束：要求数据必须来自 NSIDC 官方产品，禁止 `mockData`；要求把 9 月范围多边形转成 GeoJSON 后再用极射投影绘制。
- 人工纠偏记录：
  1. 时间口径：最初拟写“40 年”，按日历年 1985–2025 实为 41 年，最终统一为“1985–2025”，不出现“40 年”表述。
  2. 缺失值处理：官方 CSV 中 1987-12、1988-01 为 `-9999`，若直接求和会得到负的年均范围，已改为把负值视为缺失。
  3. 投影选择：避免 Web Mercator 展示极地，改用北极极射投影，并统一把 `EPSG:3411` 转为经纬度后再重投影，保证冰缘与海岸线对齐。
  4. 指标区分：明确“海冰范围（15% 阈值）”与“海冰密集度”不同，图面只用范围指标并写清定义。
  5. 冰龄视觉：底图改为与年际变化、季节变化一致的圆形北极极射地图；色带采用参考图的 1、2、3、4、5+ 年龄方案，并把 0 单独注明为开放水域。
  6. 冰龄时间口径：1985–2025 共 41 个年度快照，每年取 9 月 15 日前后最近一周，而不是把全部周数据加载到网页。
  7. 冰龄颜色与数据类别：按参考图拆成 0、1、2、3、4、5+ 六级，没有把 4 年冰并入 5 年以上；同时用经纬度与陆地掩膜抽检网格索引，确认行对应 y、列对应 x，避免网格转置。

作者：吴小炎。
