(function () {
  'use strict';

  const DISPLAY = '+proj=stere +lat_0=90 +lat_ts=70 +lon_0=180 +x_0=0 +y_0=0 +a=6378273 +b=6356889.449 +units=m +no_defs';
  const displayProj = proj4('EPSG:4326', DISPLAY);
  const forward = displayProj.forward;
  const inverse = displayProj.inverse;

  const MIN_YEAR = 1985;
  const MAX_YEAR = 2025;

  const mapEl = document.getElementById('map');
  const chartEl = document.getElementById('chart');
  const yearRange = document.getElementById('yearRange');
  const yearLabel = document.getElementById('yearLabel');
  const playBtn = document.getElementById('playBtn');
  const compareBtn = document.getElementById('compareBtn');

  const statSep = document.getElementById('statSep');
  const statDelta = document.getElementById('statDelta');
  const statTrend = document.getElementById('statTrend');

  const state = {
    year: 1985,
    playing: false,
    showBaseline: true,
    playTimer: null,
  };

  const iceCache = {};
  let extent = null;
  let land = null;

  // 屏幕投影参数
  let W = 0;
  let H = 0;
  let cx = 0;
  let cy = 0;
  let scale = 0;
  let radiusPx = 0;
  let zoomScale = 1;
  let zoomTx = 0;
  let zoomTy = 0;

  function fitProjection() {
    W = mapEl.clientWidth || 800;
    H = mapEl.clientHeight || 560;
    cx = W / 2;
    cy = H / 2;
    // 55°N 对应的投影半径（米）
    const edge = forward([0, 55]);
    const radiusMeters = Math.hypot(edge[0], edge[1]);
    scale = Math.min(W, H) * 0.48 / radiusMeters;
    radiusPx = scale * radiusMeters;
  }

  function toXY(lonlat) {
    const p = forward([lonlat[0], lonlat[1]]);
    return [cx - p[0] * scale, cy - p[1] * scale];
  }

  function fromXY(px, py) {
    const mx = (cx - px) / scale;
    const my = (cy - py) / scale;
    return inverse([mx, my]);
  }

  function applyOverviewZoom() {
    const svg = mapEl.querySelector('svg');
    if (!svg) return;
    svg.style.transform = 'translate(' + zoomTx + 'px,' + zoomTy + 'px) scale(' + zoomScale + ')';
  }

  function resetOverviewZoom() {
    zoomScale = 1;
    zoomTx = 0;
    zoomTy = 0;
    applyOverviewZoom();
  }

  function zoomOverviewAt(px, py, nextScale) {
    const clamped = Math.max(1, Math.min(3.5, nextScale));
    const baseX = (px - zoomTx) / zoomScale;
    const baseY = (py - zoomTy) / zoomScale;
    zoomScale = clamped;
    zoomTx = px - baseX * clamped;
    zoomTy = py - baseY * clamped;
    applyOverviewZoom();
  }

  function ringPath(ring, close) {
    let d = '';
    for (let i = 0; i < ring.length; i++) {
      const p = toXY(ring[i]);
      d += (i === 0 ? 'M' : 'L') + p[0].toFixed(2) + ' ' + p[1].toFixed(2);
    }
    if (close) d += 'Z';
    return d;
  }

  function multipolygonPaths(coords, close) {
    const paths = [];
    for (const polygon of coords) {
      for (const ring of polygon) {
        paths.push(ringPath(ring, close));
      }
    }
    return paths;
  }

  function graticule() {
    const parts = [];
    const lats = [60, 70, 80];
    for (const lat of lats) {
      let d = '';
      for (let lon = 0; lon <= 360; lon += 2) {
        const p = toXY([lon % 360, lat]);
        d += (lon === 0 ? 'M' : 'L') + p[0].toFixed(2) + ' ' + p[1].toFixed(2);
      }
      d += 'Z';
      parts.push('<path d="' + d + '" fill="none" stroke="#29415c" stroke-width="0.8" opacity="0.75"/>');
    }
    for (let lon = 0; lon < 360; lon += 45) {
      let d = '';
      for (let lat = 90; lat >= 55; lat -= 1) {
        const p = toXY([lon, lat]);
        d += (lat === 90 ? 'M' : 'L') + p[0].toFixed(2) + ' ' + p[1].toFixed(2);
      }
      parts.push('<path d="' + d + '" fill="none" stroke="#22364d" stroke-width="0.7" opacity="0.6"/>');
    }
    return parts.join('');
  }

  function landPaths() {
    if (!land) return '';
    const parts = [];
    for (const feature of land.features) {
      const geom = feature.geometry;
      if (!geom) continue;
      let coords = [];
      if (geom.type === 'Polygon') coords = [geom.coordinates];
      else if (geom.type === 'MultiPolygon') coords = geom.coordinates;
      else continue;

      let maxLat = -90;
      for (const poly of coords) {
        for (const ring of poly) {
          for (const pt of ring) {
            if (pt[1] > maxLat) maxLat = pt[1];
          }
        }
      }
      if (maxLat < 50) continue;

      for (const poly of coords) {
        for (const ring of poly) {
          parts.push('<path d="' + ringPath(ring, true) + '" fill="#31445c" stroke="#415871" stroke-width="0.6"/>');
        }
      }
    }
    return parts.join('');
  }

  function icePaths(year, mode) {
    const gj = iceCache[year];
    if (!gj || !gj.features) return '';
    const parts = [];
    for (const feature of gj.features) {
      const geom = feature.geometry;
      if (!geom || geom.type !== 'MultiPolygon') continue;
      for (const d of multipolygonPaths(geom.coordinates, true)) {
        if (mode === 'fill') {
          parts.push('<path d="' + d + '" fill="#a8dcec" fill-opacity="0.78" stroke="#e8f6fb" stroke-width="0.7" stroke-opacity="0.9"/>');
        } else {
          parts.push('<path d="' + d + '" fill="none" stroke="#e69f00" stroke-width="1.4" stroke-dasharray="5 4" stroke-opacity="0.9"/>');
        }
      }
    }
    return parts.join('');
  }

  function labels() {
    const items = [
      { text: '格陵兰', pos: [-42, 74], dx: 8, dy: -4 },
      { text: '加拿大', pos: [-110, 70], dx: -40, dy: 8 },
      { text: '俄罗斯', pos: [100, 72], dx: -28, dy: -2 },
      { text: '阿拉斯加', pos: [-152, 66], dx: -42, dy: 2 },
    ];
    let out = '';
    for (const item of items) {
      const p = toXY(item.pos);
      out += '<text x="' + (p[0] + item.dx).toFixed(1) + '" y="' + (p[1] + item.dy).toFixed(1) + '" fill="#9fb2c6" font-size="12" font-family="Segoe UI, PingFang SC, sans-serif">' + item.text + '</text>';
    }
    // 方位标注
    const dirs = [
      { text: '0°', lon: 0 },
      { text: '90°E', lon: 90 },
      { text: '180°', lon: 180 },
      { text: '90°W', lon: 270 },
    ];
    for (const dir of dirs) {
      const p = toXY([dir.lon, 55]);
      const ang = Math.atan2(p[1] - cy, p[0] - cx);
      const lx = cx + Math.cos(ang) * (radiusPx + 20);
      const ly = cy + Math.sin(ang) * (radiusPx + 20);
      out += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" fill="#7f95ad" font-size="11" text-anchor="middle" dominant-baseline="middle">' + dir.text + '</text>';
    }
    // 纬线标注
    for (const lat of [60, 70, 80]) {
      const p = toXY([90, lat]);
      out += '<text x="' + (p[0] + 6).toFixed(1) + '" y="' + (p[1] + 3).toFixed(1) + '" fill="#637c96" font-size="10">' + lat + '°N</text>';
    }
    return out;
  }

  function renderMap() {
    fitProjection();
    const clipId = 'mapClip';
    let s = '';
    s += '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">';
    s += '<defs><radialGradient id="oceanGrad" cx="50%" cy="42%" r="70%">';
    s += '<stop offset="0%" stop-color="#0e2845"/><stop offset="100%" stop-color="#071525"/>';
    s += '</radialGradient><clipPath id="' + clipId + '"><circle cx="' + cx + '" cy="' + cy + '" r="' + radiusPx + '"/></clipPath></defs>';
    s += '<g clip-path="url(#' + clipId + ')">';
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + radiusPx + '" fill="url(#oceanGrad)"/>';
    s += graticule();
    s += landPaths();
    if (state.showBaseline && state.year !== 1985) {
      s += icePaths(1985, 'line');
    }
    s += icePaths(state.year, 'fill');
    s += '</g>';
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + radiusPx + '" fill="none" stroke="#3c5573" stroke-width="1.2"/>';
    s += labels();
    s += '</svg>';
    mapEl.innerHTML = s;
    applyOverviewZoom();
  }

  function linreg(xs, ys) {
    const n = xs.length;
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let i = 0; i < n; i++) {
      sx += xs[i];
      sy += ys[i];
      sxy += xs[i] * ys[i];
      sxx += xs[i] * xs[i];
    }
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const intercept = (sy - slope * sx) / n;
    return { slope, intercept };
  }

  function drawChart() {
    if (!extent) return;
    const Wc = chartEl.clientWidth || 320;
    const Hc = chartEl.clientHeight || 220;
    const ml = 38, mr = 12, mt = 14, mb = 26;
    const iw = Wc - ml - mr;
    const ih = Hc - mt - mb;
    const years = extent.years;
    const sep = extent.sep;
    const yMin = 2.5;
    const yMax = 8.5;

    function x(y) { return ml + ((y - MIN_YEAR) / (MAX_YEAR - MIN_YEAR)) * iw; }
    function y(v) { return mt + (1 - (v - yMin) / (yMax - yMin)) * ih; }

    let s = '<svg viewBox="0 0 ' + Wc + ' ' + Hc + '" preserveAspectRatio="none" style="width:100%;height:100%">';
    // 网格与坐标
    for (let tick = 3; tick <= 8; tick++) {
      s += '<line x1="' + ml + '" y1="' + y(tick) + '" x2="' + (Wc - mr) + '" y2="' + y(tick) + '" stroke="#e2e8ef" stroke-width="1"/>';
      s += '<text x="' + (ml - 6) + '" y="' + (y(tick) + 3) + '" fill="#8796a8" font-size="10" text-anchor="end">' + tick + '</text>';
    }
    for (let yy = MIN_YEAR; yy <= MAX_YEAR; yy += 5) {
      s += '<text x="' + x(yy) + '" y="' + (Hc - 8) + '" fill="#8796a8" font-size="10" text-anchor="middle">' + yy + '</text>';
    }
    // 九月（最小范围）
    let dSep = '';
    for (let i = 0; i < years.length; i++) {
      if (sep[i] == null) continue;
      dSep += (dSep ? 'L' : 'M') + x(years[i]).toFixed(1) + ' ' + y(sep[i]).toFixed(1);
    }
    s += '<path d="' + dSep + '" fill="none" stroke="#2f8fb8" stroke-width="2.2" stroke-linejoin="round"/>';
    // 趋势线
    const reg = linreg(years, sep);
    const y1 = reg.slope * MIN_YEAR + reg.intercept;
    const y2 = reg.slope * MAX_YEAR + reg.intercept;
    s += '<line x1="' + x(MIN_YEAR) + '" y1="' + y(y1) + '" x2="' + x(MAX_YEAR) + '" y2="' + y(y2) + '" stroke="#e69f00" stroke-width="1.6" stroke-dasharray="6 4"/>';
    // 当前年份标记
    const idx = years.indexOf(state.year);
    if (idx >= 0 && sep[idx] != null) {
      s += '<circle cx="' + x(state.year) + '" cy="' + y(sep[idx]) + '" r="4" fill="#e69f00" stroke="#fff" stroke-width="1.4"/>';
    }
    s += '</svg>';
    chartEl.innerHTML = s;

    // 图例
    const legend = document.createElement('div');
    legend.className = 'chart-legend';
    legend.innerHTML =
      '<span><i style="background:#2f8fb8"></i>9 月最小范围</span>' +
      '<span><i style="background:#e69f00"></i>线性趋势</span>';
    const old = chartEl.parentElement.querySelector('.chart-legend');
    if (old) old.remove();
    chartEl.parentElement.appendChild(legend);
  }

  function updateStats() {
    if (!extent) return;
    const i = extent.years.indexOf(state.year);
    if (i < 0) return;
    const sepVal = extent.sep[i];
    const baseVal = extent.sep[0];
    const reg = linreg(extent.years, extent.sep);

    statSep.textContent = sepVal == null ? '—' : sepVal.toFixed(2) + ' 百万 km²';
    if (sepVal != null && baseVal != null) {
      const diffWan = (baseVal - sepVal) * 100;
      if (diffWan >= 0) {
        statDelta.textContent = '减少 ' + diffWan.toFixed(0) + ' 万 km²';
      } else {
        statDelta.textContent = '增加 ' + Math.abs(diffWan).toFixed(0) + ' 万 km²';
      }
    } else {
      statDelta.textContent = '—';
    }
    const perDecadeWan = reg.slope * 10 * 100;
    statTrend.textContent = (perDecadeWan >= 0 ? '每十年 +' : '每十年 ') + perDecadeWan.toFixed(1) + ' 万 km²';
  }

  async function getIce(year) {
    if (iceCache[year]) return iceCache[year];
    const res = await fetch('data/ice/' + year + '.json');
    if (!res.ok) throw new Error('ice load failed ' + year);
    const gj = await res.json();
    iceCache[year] = gj;
    return gj;
  }

  async function setYear(year) {
    year = Math.max(MIN_YEAR, Math.min(MAX_YEAR, year));
    state.year = year;
    yearRange.value = year;
    yearLabel.textContent = year;
    try {
      await getIce(year);
      renderMap();
      updateStats();
      drawChart();
      prefetchNeighbors(year);
    } catch (err) {
      console.error(err);
    }
  }

  function prefetchNeighbors(year) {
    [year - 1, year + 1].forEach((y) => {
      if (y >= MIN_YEAR && y <= MAX_YEAR && !iceCache[y]) {
        getIce(y).catch(() => {});
      }
    });
  }

  function togglePlay() {
    state.playing = !state.playing;
    playBtn.textContent = state.playing ? '暂停' : '播放';
    if (state.playing) {
      state.playTimer = setInterval(() => {
        let next = state.year + 1;
        if (next > MAX_YEAR) next = MIN_YEAR;
        setYear(next);
      }, 700);
    } else if (state.playTimer) {
      clearInterval(state.playTimer);
      state.playTimer = null;
    }
  }

  function formatTooltipLonLat(ll) {
    const lon = Math.abs(ll[0]).toFixed(1) + '°' + (ll[0] >= 0 ? 'E' : 'W');
    const lat = Math.abs(ll[1]).toFixed(1) + '°' + (ll[1] >= 0 ? 'N' : 'S');
    return lon + ', ' + lat;
  }

  function initEvents() {
    yearRange.addEventListener('input', () => setYear(parseInt(yearRange.value, 10)));
    playBtn.addEventListener('click', togglePlay);
    compareBtn.addEventListener('click', () => {
      state.showBaseline = !state.showBaseline;
      compareBtn.textContent = state.showBaseline ? '对比 1985' : '显示 1985 参考线';
      renderMap();
    });

    chartEl.addEventListener('click', (e) => {
      const rect = chartEl.getBoundingClientRect();
      const frac = (e.clientX - rect.left - 38) / (rect.width - 38 - 12);
      if (frac < 0 || frac > 1) return;
      const year = Math.round(MIN_YEAR + frac * (MAX_YEAR - MIN_YEAR));
      setYear(year);
    });

    // 地图悬停或点击/触摸后显示经纬度
    const tip = document.createElement('div');
    tip.id = 'mapTooltip';
    tip.dataset.pinned = '0';
    tip.style.cssText = 'position:absolute;pointer-events:none;background:rgba(7,21,37,.85);color:#dfe8f2;padding:4px 7px;border-radius:5px;font-size:11px;display:none;z-index:5';
    mapEl.parentElement.appendChild(tip);

    function showOverviewTip(e, pin) {
      const rect = mapEl.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const vx = px * (W / rect.width);
      const vy = py * (H / rect.height);
      const baseX = (vx - zoomTx) / zoomScale;
      const baseY = (vy - zoomTy) / zoomScale;
      const dx = baseX - W / 2;
      const dy = baseY - H / 2;
      if (dx * dx + dy * dy > radiusPx * radiusPx) {
        tip.style.display = 'none';
        return false;
      }
      const ll = fromXY(baseX, baseY);
      tip.dataset.pinned = pin ? '1' : '0';
      tip.style.border = pin ? '1px solid rgba(104, 202, 215, .8)' : '0';
      tip.style.display = 'block';
      tip.style.left = (e.clientX - rect.left + 12) + 'px';
      tip.style.top = (e.clientY - rect.top + 12) + 'px';
      tip.textContent = formatTooltipLonLat(ll);
      return true;
    }

    mapEl.addEventListener('mousemove', (e) => {
      if (tip.dataset.pinned === '1') return;
      showOverviewTip(e, false);
    });
    mapEl.addEventListener('pointerup', (e) => {
      if (e.button && e.button !== 0) return;
      const rect = mapEl.getBoundingClientRect();
      if (showOverviewTip(e, true)) {
        zoomOverviewAt(e.clientX - rect.left, e.clientY - rect.top, zoomScale * 1.6);
      }
    });
    mapEl.addEventListener('mouseleave', () => {
      if (tip.dataset.pinned !== '1') tip.style.display = 'none';
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        tip.dataset.pinned = '0';
        tip.style.display = 'none';
      }
    });

    const overviewZoomControls = document.querySelector('[data-map="overview"]');
    overviewZoomControls.querySelectorAll('[data-zoom]').forEach((button) => {
      button.addEventListener('click', () => {
        const action = button.dataset.zoom;
        if (action === 'reset') resetOverviewZoom();
        else zoomOverviewAt(W / 2, H / 2, zoomScale * (action === 'in' ? 1.45 : 1 / 1.45));
      });
    });

    window.addEventListener('resize', () => {
      zoomScale = 1;
      zoomTx = 0;
      zoomTy = 0;
      renderMap();
      drawChart();
    });
  }

  async function init() {
    initEvents();
    try {
      const [extentRes, landRes] = await Promise.all([
        fetch('data/extent.json').then((r) => r.json()),
        fetch('data/ne_110m_land.geojson').then((r) => r.json()),
      ]);
      extent = extentRes;
      land = landRes;
      await Promise.all([getIce(1985), getIce(state.year)]);
      renderMap();
      updateStats();
      drawChart();
      const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduceMotion) togglePlay();
    } catch (err) {
      console.error(err);
      mapEl.innerHTML = '<div style="color:#dfe8f2;padding:24px">数据加载失败，请通过本地服务器访问（python -m http.server 8000）。</div>';
    }
  }

  init();
})();
