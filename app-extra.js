(function () {
  'use strict';

  const MIN_YEAR = 1985;
  const MAX_YEAR = 2025;
  const DISPLAY = '+proj=stere +lat_0=90 +lat_ts=70 +lon_0=180 +x_0=0 +y_0=0 +a=6378273 +b=6356889.449 +units=m +no_defs';
  const displayProj = proj4('EPSG:4326', DISPLAY);
  const forward = displayProj.forward;
  const inverse = displayProj.inverse;

  const seasonalMapEl = document.getElementById('seasonalMap');
  const seasonMonthInput = document.getElementById('seasonMonth');
  const seasonMonthLabel = document.getElementById('seasonMonthLabel');
  const seasonPlayBtn = document.getElementById('seasonPlayBtn');
  const seasonDateLabel = document.getElementById('seasonalDateLabel');
  const seasonExtentLabel = document.getElementById('seasonalExtentLabel');
  const seasonMaxEl = document.getElementById('seasonMax');
  const seasonMinEl = document.getElementById('seasonMin');
  const seasonAmplitudeEl = document.getElementById('seasonAmplitude');
  const seasonChartEl = document.getElementById('seasonChart');
  const seasonLegendEl = document.getElementById('seasonLegend');
  const seasonalInsightEl = document.getElementById('seasonalInsight');
  const seasonYearPills = Array.from(document.querySelectorAll('.year-pill'));

  const ageRange = document.getElementById('ageRange');
  const ageYearLabel = document.getElementById('ageYearLabel');
  const agePlayBtn = document.getElementById('agePlayBtn');
  const ageImage = document.getElementById('ageImage');
  const ageVisual = document.getElementById('ageVisual');
  const ageLabelsEl = document.getElementById('ageLabels');
  const ageDateEl = document.getElementById('ageDate');
  const ageOldShareEl = document.getElementById('ageOldShare');
  const ageOldAreaEl = document.getElementById('ageOldArea');
  const ageChartEl = document.getElementById('ageChart');
  const ageInsightEl = document.getElementById('ageInsight');

  const seasonalState = {
    year: 1985,
    month: 9,
    playing: false,
    timer: null,
  };

  const ageState = {
    year: 1985,
    playing: false,
    timer: null,
  };

  let seasonZoomScale = 1;
  let seasonZoomTx = 0;
  let seasonZoomTy = 0;
  let ageZoomScale = 1;
  let ageZoomTx = 0;
  let ageZoomTy = 0;

  const seasonalCache = {};
  let extentData = null;
  let landData = null;
  let ageData = null;
  let currentView = 'overview';
  let seasonalCtx = null;

  const seasonColors = {
    1985: '#173b5b',
    1995: '#216a8e',
    2005: '#2f8fb8',
    2015: '#65b6c6',
    2025: '#e69f00',
  };

  const ageColors = ['#0b4f9c', '#2384b5', '#64b9b0', '#b7e2df', '#ffffff'];

  function roundPath(p) {
    return p[0].toFixed(2) + ' ' + p[1].toFixed(2);
  }

  function polarContext(el) {
    const W = el.clientWidth || 800;
    const H = el.clientHeight || 560;
    const cx = W / 2;
    const cy = H / 2;
    const edge = forward([0, 55]);
    const radiusMeters = Math.hypot(edge[0], edge[1]);
    const scale = Math.min(W, H) * 0.48 / radiusMeters;
    const radiusPx = scale * radiusMeters;
    const toXY = (lonlat) => {
      const p = forward([lonlat[0], lonlat[1]]);
      return [cx - p[0] * scale, cy - p[1] * scale];
    };
    const fromXY = (px, py) => inverse([(cx - px) / scale, (cy - py) / scale]);
    return { W, H, cx, cy, scale, radiusPx, toXY, fromXY };
  }

  function applySeasonZoom() {
    const svg = seasonalMapEl.querySelector('svg');
    if (!svg) return;
    svg.style.transform = 'translate(' + seasonZoomTx + 'px,' + seasonZoomTy + 'px) scale(' + seasonZoomScale + ')';
  }

  function resetSeasonZoom() {
    seasonZoomScale = 1;
    seasonZoomTx = 0;
    seasonZoomTy = 0;
    applySeasonZoom();
  }

  function zoomSeasonAt(px, py, nextScale) {
    const clamped = Math.max(1, Math.min(3.5, nextScale));
    const baseX = (px - seasonZoomTx) / seasonZoomScale;
    const baseY = (py - seasonZoomTy) / seasonZoomScale;
    seasonZoomScale = clamped;
    seasonZoomTx = px - baseX * clamped;
    seasonZoomTy = py - baseY * clamped;
    applySeasonZoom();
  }

  function applyAgeZoom() {
    if (!ageVisual) return;
    ageVisual.style.transform = 'translate(' + ageZoomTx + 'px,' + ageZoomTy + 'px) scale(' + ageZoomScale + ')';
  }

  function resetAgeZoom() {
    ageZoomScale = 1;
    ageZoomTx = 0;
    ageZoomTy = 0;
    applyAgeZoom();
  }

  function zoomAgeAt(px, py, nextScale) {
    const clamped = Math.max(1, Math.min(3.5, nextScale));
    const baseX = (px - ageZoomTx) / ageZoomScale;
    const baseY = (py - ageZoomTy) / ageZoomScale;
    ageZoomScale = clamped;
    ageZoomTx = px - baseX * clamped;
    ageZoomTy = py - baseY * clamped;
    applyAgeZoom();
  }

  function ringPath(ctx, ring) {
    let d = '';
    for (let i = 0; i < ring.length; i++) {
      const p = ctx.toXY(ring[i]);
      d += (i === 0 ? 'M' : 'L') + roundPath(p);
    }
    return d + 'Z';
  }

  function landPaths(ctx) {
    if (!landData) return '';
    const out = [];
    for (const feature of landData.features) {
      const geom = feature.geometry;
      if (!geom) continue;
      const polygons = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
      let maxLat = -90;
      for (const poly of polygons) for (const ring of poly) for (const pt of ring) if (pt[1] > maxLat) maxLat = pt[1];
      if (maxLat < 50) continue;
      for (const poly of polygons) {
        for (const ring of poly) {
          out.push('<path d="' + ringPath(ctx, ring) + '" fill="#31445c" stroke="#415871" stroke-width="0.55"/>');
        }
      }
    }
    return out.join('');
  }

  function graticule(ctx) {
    const out = [];
    for (const lat of [60, 70, 80]) {
      let d = '';
      for (let lon = 0; lon <= 360; lon += 3) {
        const p = ctx.toXY([lon % 360, lat]);
        d += (lon === 0 ? 'M' : 'L') + roundPath(p);
      }
      out.push('<path d="' + d + 'Z" fill="none" stroke="#2a4058" stroke-width="0.8" opacity="0.8"/>');
    }
    for (let lon = 0; lon < 360; lon += 45) {
      let d = '';
      for (let lat = 90; lat >= 55; lat -= 2) {
        const p = ctx.toXY([lon, lat]);
        d += (lat === 90 ? 'M' : 'L') + roundPath(p);
      }
      out.push('<path d="' + d + '" fill="none" stroke="#22384f" stroke-width="0.7" opacity="0.7"/>');
    }
    return out.join('');
  }

  function seasonalFeature(year, month) {
    const gj = seasonalCache[year];
    if (!gj) return null;
    return gj.features.find((f) => f.properties.month === month) || null;
  }

  function drawSeasonalMap() {
    if (!seasonalMapEl) return;
    const ctx = polarContext(seasonalMapEl);
    seasonalCtx = ctx;
    const feature = seasonalFeature(seasonalState.year, seasonalState.month);
    let paths = '';
    if (feature && feature.geometry && feature.geometry.type === 'MultiPolygon') {
      for (const poly of feature.geometry.coordinates) {
        for (const ring of poly) {
          paths += '<path d="' + ringPath(ctx, ring) + '" fill="#a8dcec" fill-opacity="0.8" stroke="#e8f6fb" stroke-width="0.65"/>';
        }
      }
    }
    let s = '<svg viewBox="0 0 ' + ctx.W + ' ' + ctx.H + '" preserveAspectRatio="xMidYMid meet">';
    s += '<defs><radialGradient id="seasonOcean" cx="50%" cy="42%" r="70%">';
    s += '<stop offset="0%" stop-color="#0e2845"/><stop offset="100%" stop-color="#071525"/>';
    s += '</radialGradient><clipPath id="seasonClip"><circle cx="' + ctx.cx + '" cy="' + ctx.cy + '" r="' + ctx.radiusPx + '"/></clipPath></defs>';
    s += '<g clip-path="url(#seasonClip)">';
    s += '<circle cx="' + ctx.cx + '" cy="' + ctx.cy + '" r="' + ctx.radiusPx + '" fill="url(#seasonOcean)"/>';
    s += graticule(ctx);
    s += landPaths(ctx);
    s += paths;
    s += '</g>';
    s += '<circle cx="' + ctx.cx + '" cy="' + ctx.cy + '" r="' + ctx.radiusPx + '" fill="none" stroke="#3c5573"/>';
    const labels = [
      ['格陵兰', -42, 74, 8, -3],
      ['加拿大', -110, 70, -40, 7],
      ['俄罗斯', 100, 72, -26, -2],
      ['阿拉斯加', -152, 66, -44, 2],
    ];
    for (const [text, lon, lat, dx, dy] of labels) {
      const p = ctx.toXY([lon, lat]);
      s += '<text x="' + (p[0] + dx) + '" y="' + (p[1] + dy) + '" fill="#9fb2c6" font-size="12" font-family="Segoe UI, PingFang SC, sans-serif">' + text + '</text>';
    }
    const dirs = [
      { text: '0°', lon: 0 },
      { text: '90°E', lon: 90 },
      { text: '180°', lon: 180 },
      { text: '90°W', lon: 270 },
    ];
    for (const dir of dirs) {
      const p = ctx.toXY([dir.lon, 55]);
      const ang = Math.atan2(p[1] - ctx.cy, p[0] - ctx.cx);
      const lx = ctx.cx + Math.cos(ang) * (ctx.radiusPx + 20);
      const ly = ctx.cy + Math.sin(ang) * (ctx.radiusPx + 20);
      s += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" fill="#7f95ad" font-size="11" text-anchor="middle" dominant-baseline="middle">' + dir.text + '</text>';
    }
    for (const lat of [60, 70, 80]) {
      const p = ctx.toXY([90, lat]);
      s += '<text x="' + (p[0] + 6).toFixed(1) + '" y="' + (p[1] + 3).toFixed(1) + '" fill="#637c96" font-size="10">' + lat + '°N</text>';
    }
    s += '</svg>';
    seasonalMapEl.innerHTML = s;
    applySeasonZoom();
  }

  function updateSeasonalStats() {
    if (!extentData) return;
    const idx = extentData.years.indexOf(seasonalState.year);
    if (idx < 0) return;
    const max = extentData.monthly[3][idx];
    const min = extentData.monthly[9][idx];
    const current = extentData.monthly[seasonalState.month][idx];
    seasonMaxEl.textContent = max == null ? '—' : max.toFixed(2) + ' 百万 km²';
    seasonMinEl.textContent = min == null ? '—' : min.toFixed(2) + ' 百万 km²';
    seasonAmplitudeEl.textContent = max != null && min != null ? (max - min).toFixed(2) + ' 百万 km²' : '—';
    seasonDateLabel.textContent = seasonalState.year + ' 年 ' + seasonalState.month + ' 月';
    seasonExtentLabel.textContent = current == null ? '—' : current.toFixed(2) + ' 百万 km²';
    seasonMonthLabel.textContent = seasonalState.month + ' 月';
  }

  function drawAgeLabels() {
    if (!ageLabelsEl) return;
    const W = ageLabelsEl.clientWidth || 1200;
    const H = ageLabelsEl.clientHeight || 700;
    ageLabelsEl.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    ageLabelsEl.setAttribute('font-family', 'Segoe UI, PingFang SC, Microsoft YaHei, sans-serif');
    const cx = W / 2;
    const cy = H / 2;
    const edge = forward([0, 55]);
    const radiusMeters = Math.hypot(edge[0], edge[1]);
    const scale = Math.min(W, H) * 0.48 / radiusMeters;
    const radiusPx = scale * radiusMeters;
    const toXY = (lonlat) => {
      const p = forward([lonlat[0], lonlat[1]]);
      return [cx - p[0] * scale, cy - p[1] * scale];
    };

    let out = '';
    const countries = [
      { text: '格陵兰', pos: [-42, 74], dx: 8, dy: -4 },
      { text: '加拿大', pos: [-110, 70], dx: -40, dy: 8 },
      { text: '俄罗斯', pos: [100, 72], dx: -28, dy: -2 },
      { text: '阿拉斯加', pos: [-152, 66], dx: -42, dy: 2 },
    ];
    for (const item of countries) {
      const p = toXY(item.pos);
      out += '<text x="' + (p[0] + item.dx).toFixed(1) + '" y="' + (p[1] + item.dy).toFixed(1) +
        '" fill="#9fb2c6" font-size="12" font-family="Segoe UI, PingFang SC, sans-serif">' + item.text + '</text>';
    }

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
      out += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) +
        '" fill="#7f95ad" font-size="11" text-anchor="middle" dominant-baseline="middle">' + dir.text + '</text>';
    }

    for (const lat of [60, 70, 80]) {
      const p = toXY([90, lat]);
      out += '<text x="' + (p[0] + 6).toFixed(1) + '" y="' + (p[1] + 3).toFixed(1) +
        '" fill="#637c96" font-size="10">' + lat + '°N</text>';
    }
    ageLabelsEl.innerHTML = out;
  }

  function drawSeasonChart() {
    if (!extentData || !seasonChartEl) return;
    const W = seasonChartEl.clientWidth || 340;
    const H = seasonChartEl.clientHeight || 220;
    const ml = 38, mr = 34, mt = 14, mb = 24;
    const iw = W - ml - mr;
    const ih = H - mt - mb;
    const yMin = 3;
    const yMax = 17;
    const x = (m) => ml + (m - 1) / 11 * iw;
    const y = (v) => mt + (1 - (v - yMin) / (yMax - yMin)) * ih;
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="width:100%;height:100%">';
    for (let v = 4; v <= 16; v += 4) {
      s += '<line x1="' + ml + '" y1="' + y(v) + '" x2="' + (W - mr) + '" y2="' + y(v) + '" stroke="#e5eaf0"/>';
      s += '<text x="' + (ml - 6) + '" y="' + (y(v) + 3) + '" fill="#8796a8" font-size="10" text-anchor="end">' + v + '</text>';
    }
    for (let m = 1; m <= 12; m++) {
      if (m === 1 || m % 2 === 0) {
        s += '<text x="' + x(m) + '" y="' + (H - 7) + '" fill="#8796a8" font-size="10" text-anchor="middle">' + m + '</text>';
      }
    }
    for (const year of [1985, 1995, 2005, 2015, 2025]) {
      const series = extentData.monthly;
      const idx = extentData.years.indexOf(year);
      let d = '';
      for (let m = 1; m <= 12; m++) {
        const v = series[m][idx];
        if (v == null) continue;
        d += (d ? 'L' : 'M') + x(m).toFixed(1) + ' ' + y(v).toFixed(1);
      }
      s += '<path d="' + d + '" fill="none" stroke="' + seasonColors[year] + '" stroke-width="' + (year === seasonalState.year ? 2.4 : 1.6) + '" stroke-opacity="' + (year === seasonalState.year ? 1 : 0.75) + '"/>';
    }
    const idx = extentData.years.indexOf(seasonalState.year);
    const cur = extentData.monthly[seasonalState.month][idx];
    if (cur != null) {
      s += '<line x1="' + x(seasonalState.month) + '" y1="' + mt + '" x2="' + x(seasonalState.month) + '" y2="' + (H - mb) + '" stroke="#d2a33a" stroke-width="1" stroke-dasharray="3 3"/>';
      s += '<circle cx="' + x(seasonalState.month) + '" cy="' + y(cur) + '" r="4" fill="#e69f00" stroke="#fff" stroke-width="1.2"/>';
    }
    s += '</svg>';
    seasonChartEl.innerHTML = s;
    seasonLegendEl.innerHTML = [1985, 1995, 2005, 2015, 2025].map((year) => '<span><i style="background:' + seasonColors[year] + '"></i>' + year + '</span>').join('');
  }

  async function loadSeasonal(year) {
    if (seasonalCache[year]) return seasonalCache[year];
    const res = await fetch('data/seasonal/' + year + '.json');
    if (!res.ok) throw new Error('seasonal load failed ' + year);
    seasonalCache[year] = await res.json();
    return seasonalCache[year];
  }

  async function setSeasonalYear(year) {
    seasonalState.year = year;
    seasonYearPills.forEach((btn) => btn.classList.toggle('active', Number(btn.dataset.year) === year));
    try {
      await loadSeasonal(year);
      drawSeasonalMap();
      updateSeasonalStats();
      drawSeasonChart();
    } catch (err) {
      console.error(err);
    }
  }

  function setSeasonalMonth(month) {
    seasonalState.month = Math.max(1, Math.min(12, month));
    seasonMonthInput.value = seasonalState.month;
    drawSeasonalMap();
    updateSeasonalStats();
    drawSeasonChart();
  }

  function toggleSeasonPlay() {
    seasonalState.playing = !seasonalState.playing;
    seasonPlayBtn.textContent = seasonalState.playing ? '暂停' : '播放全年';
    if (seasonalState.playing) {
      seasonalState.timer = setInterval(() => {
        setSeasonalMonth(seasonalState.month === 12 ? 1 : seasonalState.month + 1);
      }, 900);
    } else if (seasonalState.timer) {
      clearInterval(seasonalState.timer);
      seasonalState.timer = null;
    }
  }

  function setAgeYear(year) {
    ageState.year = Math.max(MIN_YEAR, Math.min(MAX_YEAR, year));
    ageRange.value = ageState.year;
    ageYearLabel.textContent = ageState.year;
    ageImage.src = 'data/age/' + ageState.year + '.png';
    updateAgeStats();
    drawAgeChart();
    [ageState.year - 1, ageState.year + 1].forEach((y) => {
      if (y >= MIN_YEAR && y <= MAX_YEAR) {
        const img = new Image();
        img.src = 'data/age/' + y + '.png';
      }
    });
  }

  function ageRow(year) {
    if (!ageData) return null;
    return ageData.years.find((r) => r.year === year) || null;
  }

  function updateAgeStats() {
    const row = ageRow(ageState.year);
    if (!row) {
      ageDateEl.textContent = '—';
      ageOldShareEl.textContent = '—';
      ageOldAreaEl.textContent = '—';
      return;
    }
    ageDateEl.textContent = row.date;
    ageOldShareEl.textContent = row.age5plusShare.toFixed(1) + '%';
    ageOldAreaEl.textContent = row.age5plusAreaMillionKm2.toFixed(2) + ' 百万 km²';
  }

  function updateInsights() {
    if (extentData) {
      const i85 = extentData.years.indexOf(1985);
      const i25 = extentData.years.indexOf(2025);
      if (i85 >= 0 && i25 >= 0) {
        const m85 = extentData.monthly[3][i85];
        const s85 = extentData.monthly[9][i85];
        const m25 = extentData.monthly[3][i25];
        const s25 = extentData.monthly[9][i25];
        seasonalInsightEl.textContent =
          '1985→2025：3 月范围从 ' + m85.toFixed(2) + ' 降至 ' + m25.toFixed(2) +
          '，9 月从 ' + s85.toFixed(2) + ' 降至 ' + s25.toFixed(2) +
          ' 百万 km²；季节幅度没有同步消失，但整条季节曲线在整体下移。';
      }
    }
    if (ageData) {
      const a85 = ageRow(1985);
      const a25 = ageRow(2025);
      if (a85 && a25) {
        ageInsightEl.textContent =
          '5 年以上多年冰占冰覆盖面积的比例，从 1985 年的 ' + a85.age5plusShare.toFixed(1) +
          '% 降至 2025 年的 ' + a25.age5plusShare.toFixed(1) +
          '%；估计面积从 ' + a85.age5plusAreaMillionKm2.toFixed(2) +
          ' 降至 ' + a25.age5plusAreaMillionKm2.toFixed(2) + ' 百万 km²。';
      }
    }
  }

  function drawAgeChart() {
    if (!ageData || !ageChartEl) return;
    const W = ageChartEl.clientWidth || 340;
    const H = ageChartEl.clientHeight || 220;
    const ml = 38, mr = 10, mt = 14, mb = 24;
    const iw = W - ml - mr;
    const ih = H - mt - mb;
    const rows = ageData.years;
    const x = (year) => ml + (year - MIN_YEAR) / (MAX_YEAR - MIN_YEAR) * iw;
    const y = (v) => mt + (1 - v / 100) * ih;
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" style="width:100%;height:100%">';
    for (let v = 0; v <= 100; v += 25) {
      s += '<line x1="' + ml + '" y1="' + y(v) + '" x2="' + (W - mr) + '" y2="' + y(v) + '" stroke="#e5eaf0"/>';
      s += '<text x="' + (ml - 6) + '" y="' + (y(v) + 3) + '" fill="#8796a8" font-size="10" text-anchor="end">' + v + '</text>';
    }
    for (let year = 1985; year <= 2025; year += 10) {
      s += '<text x="' + x(year) + '" y="' + (H - 6) + '" fill="#8796a8" font-size="10" text-anchor="middle">' + year + '</text>';
    }
    const keys = ['age1Share', 'age2Share', 'age3Share', 'age4Share', 'age5plusShare'];
    const cumulative = new Array(rows.length + 1).fill(0);
    for (let k = 0; k < keys.length; k++) {
      const lower = [];
      const upper = [];
      for (let i = 0; i < rows.length; i++) {
        lower.push(cumulative[i]);
        cumulative[i] += rows[i][keys[k]];
        upper.push(cumulative[i]);
      }
      let d = '';
      for (let i = 0; i < rows.length; i++) d += (i ? 'L' : 'M') + x(rows[i].year).toFixed(1) + ' ' + y(upper[i]).toFixed(1);
      for (let i = rows.length - 1; i >= 0; i--) d += 'L' + x(rows[i].year).toFixed(1) + ' ' + y(lower[i]).toFixed(1);
      s += '<path d="' + d + 'Z" fill="' + ageColors[k] + '" fill-opacity="0.9"/>';
    }
    // 4+ share boundary
    let oldLine = '';
    for (let i = 0; i < rows.length; i++) {
      oldLine += (i ? 'L' : 'M') + x(rows[i].year).toFixed(1) + ' ' + y(rows[i].age1Share + rows[i].age2Share + rows[i].age3Share + rows[i].age4Share).toFixed(1);
    }
    s += '<path d="' + oldLine + '" fill="none" stroke="#ffffff" stroke-width="1" stroke-opacity="0.75"/>';
    s += '<line x1="' + x(ageState.year) + '" y1="' + mt + '" x2="' + x(ageState.year) + '" y2="' + (H - mb) + '" stroke="#1d2733" stroke-width="1" stroke-dasharray="3 3"/>';
    s += '</svg>';
    ageChartEl.innerHTML = s;
  }

  function toggleAgePlay() {
    ageState.playing = !ageState.playing;
    agePlayBtn.textContent = ageState.playing ? '暂停' : '播放年份';
    if (ageState.playing) {
      ageState.timer = setInterval(() => {
        setAgeYear(ageState.year === MAX_YEAR ? MIN_YEAR : ageState.year + 1);
      }, 650);
    } else if (ageState.timer) {
      clearInterval(ageState.timer);
      ageState.timer = null;
    }
  }

  function initTabs() {
    document.querySelectorAll('.view-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const view = tab.dataset.view;
        if (view !== 'seasonal' && seasonalState.playing) toggleSeasonPlay();
        if (view !== 'age' && ageState.playing) toggleAgePlay();
        currentView = view;
        document.querySelectorAll('.view-tab').forEach((t) => t.classList.toggle('active', t === tab));
        document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
        const runAfterLayout = window.requestAnimationFrame || ((cb) => setTimeout(cb, 0));
        runAfterLayout(() => {
          if (view === 'seasonal') {
            drawSeasonalMap();
            drawSeasonChart();
          } else if (view === 'age') {
            drawAgeLabels();
            drawAgeChart();
          } else {
            window.dispatchEvent(new Event('resize'));
          }
        });
      });
    });
  }

  function createMapTooltip(container) {
    const tip = document.createElement('div');
    tip.className = 'map-tooltip';
    tip.dataset.pinned = '0';
    tip.style.cssText = 'position:absolute;pointer-events:none;background:rgba(7,21,37,.85);color:#dfe8f2;padding:4px 7px;border-radius:5px;font-size:11px;display:none;z-index:5';
    container.appendChild(tip);
    return tip;
  }

  function formatLonLat(ll) {
    const lon = Math.abs(ll[0]).toFixed(1) + '°' + (ll[0] >= 0 ? 'E' : 'W');
    const lat = Math.abs(ll[1]).toFixed(1) + '°' + (ll[1] >= 0 ? 'N' : 'S');
    return lon + ', ' + lat;
  }

  function placeTooltip(tip, container, event) {
    const parentRect = container.getBoundingClientRect();
    tip.style.left = (event.clientX - parentRect.left + 12) + 'px';
    tip.style.top = (event.clientY - parentRect.top + 12) + 'px';
  }

  function initEvents() {
    seasonYearPills.forEach((btn) => btn.addEventListener('click', () => setSeasonalYear(Number(btn.dataset.year))));
    seasonMonthInput.addEventListener('input', () => setSeasonalMonth(Number(seasonMonthInput.value)));
    seasonPlayBtn.addEventListener('click', toggleSeasonPlay);
    seasonChartEl.addEventListener('click', (e) => {
      const rect = seasonChartEl.getBoundingClientRect();
      const frac = (e.clientX - rect.left - 38) / (rect.width - 38 - 34);
      if (frac < 0 || frac > 1) return;
      setSeasonalMonth(Math.round(1 + frac * 11));
    });

    ageRange.addEventListener('input', () => setAgeYear(Number(ageRange.value)));
    agePlayBtn.addEventListener('click', toggleAgePlay);
    ageChartEl.addEventListener('click', (e) => {
      const rect = ageChartEl.getBoundingClientRect();
      const frac = (e.clientX - rect.left - 38) / (rect.width - 38 - 10);
      if (frac < 0 || frac > 1) return;
      setAgeYear(Math.round(MIN_YEAR + frac * (MAX_YEAR - MIN_YEAR)));
    });

    const seasonTip = createMapTooltip(seasonalMapEl.parentElement);
    function showSeasonTip(e, pin) {
      if (!seasonalCtx) return;
      const rect = seasonalMapEl.getBoundingClientRect();
      const px = (e.clientX - rect.left) * (seasonalCtx.W / rect.width);
      const py = (e.clientY - rect.top) * (seasonalCtx.H / rect.height);
      const baseX = (px - seasonZoomTx) / seasonZoomScale;
      const baseY = (py - seasonZoomTy) / seasonZoomScale;
      const dx = baseX - seasonalCtx.cx;
      const dy = baseY - seasonalCtx.cy;
      if (dx * dx + dy * dy > seasonalCtx.radiusPx * seasonalCtx.radiusPx) {
        seasonTip.style.display = 'none';
        return false;
      }
      const ll = seasonalCtx.fromXY(baseX, baseY);
      seasonTip.dataset.pinned = pin ? '1' : '0';
      seasonTip.style.border = pin ? '1px solid rgba(104, 202, 215, .8)' : '0';
      seasonTip.textContent = formatLonLat(ll);
      seasonTip.style.display = 'block';
      placeTooltip(seasonTip, seasonalMapEl.parentElement, e);
      return true;
    }
    seasonalMapEl.addEventListener('mousemove', (e) => {
      if (seasonTip.dataset.pinned === '1') return;
      showSeasonTip(e, false);
    });
    seasonalMapEl.addEventListener('pointerup', (e) => {
      if (e.button && e.button !== 0) return;
      const rect = seasonalMapEl.getBoundingClientRect();
      if (showSeasonTip(e, true)) {
        const localX = (e.clientX - rect.left) * (seasonalCtx.W / rect.width);
        const localY = (e.clientY - rect.top) * (seasonalCtx.H / rect.height);
        zoomSeasonAt(localX, localY, seasonZoomScale * 1.6);
      }
    });
    seasonalMapEl.addEventListener('mouseleave', () => {
      if (seasonTip.dataset.pinned !== '1') seasonTip.style.display = 'none';
    });

    const seasonalZoomControls = document.querySelector('[data-map="seasonal"]');
    seasonalZoomControls.querySelectorAll('[data-zoom]').forEach((button) => {
      button.addEventListener('click', () => {
        const action = button.dataset.zoom;
        if (action === 'reset') resetSeasonZoom();
        else if (seasonalCtx) {
          zoomSeasonAt(seasonalCtx.W / 2, seasonalCtx.H / 2, seasonZoomScale * (action === 'in' ? 1.45 : 1 / 1.45));
        }
      });
    });

    const ageFrame = ageVisual.parentElement;
    const ageTip = createMapTooltip(ageFrame);
    function showAgeTip(e, pin) {
      const rect = ageFrame.getBoundingClientRect();
      const W = rect.width;
      const H = rect.height;
      const cx = W / 2;
      const cy = H / 2;
      const edge = forward([0, 55]);
      const radiusMeters = Math.hypot(edge[0], edge[1]);
      const scale = Math.min(W, H) * 0.48 / radiusMeters;
      const radiusPx = scale * radiusMeters;
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const baseX = (px - ageZoomTx) / ageZoomScale;
      const baseY = (py - ageZoomTy) / ageZoomScale;
      const dx = baseX - cx;
      const dy = baseY - cy;
      if (dx * dx + dy * dy > radiusPx * radiusPx) {
        ageTip.style.display = 'none';
        return false;
      }
      const ll = inverse([(cx - baseX) / scale, (cy - baseY) / scale]);
      ageTip.dataset.pinned = pin ? '1' : '0';
      ageTip.style.border = pin ? '1px solid rgba(104, 202, 215, .8)' : '0';
      ageTip.textContent = formatLonLat(ll);
      ageTip.style.display = 'block';
      placeTooltip(ageTip, ageFrame, e);
      return true;
    }
    ageImage.addEventListener('mousemove', (e) => {
      if (ageTip.dataset.pinned === '1') return;
      showAgeTip(e, false);
    });
    ageImage.addEventListener('pointerup', (e) => {
      if (e.button && e.button !== 0) return;
      const rect = ageFrame.getBoundingClientRect();
      if (showAgeTip(e, true)) {
        zoomAgeAt(e.clientX - rect.left, e.clientY - rect.top, ageZoomScale * 1.6);
      }
    });
    ageImage.addEventListener('mouseleave', () => {
      if (ageTip.dataset.pinned !== '1') ageTip.style.display = 'none';
    });

    const ageZoomControls = document.querySelector('[data-map="age"]');
    ageZoomControls.querySelectorAll('[data-zoom]').forEach((button) => {
      button.addEventListener('click', () => {
        const action = button.dataset.zoom;
        const rect = ageFrame.getBoundingClientRect();
        if (action === 'reset') resetAgeZoom();
        else zoomAgeAt(rect.width / 2, rect.height / 2, ageZoomScale * (action === 'in' ? 1.45 : 1 / 1.45));
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        seasonTip.dataset.pinned = '0';
        seasonTip.style.display = 'none';
        ageTip.dataset.pinned = '0';
        ageTip.style.display = 'none';
      }
    });

    window.addEventListener('resize', () => {
      if (currentView === 'seasonal') {
        seasonZoomScale = 1;
        seasonZoomTx = 0;
        seasonZoomTy = 0;
        drawSeasonalMap();
        drawSeasonChart();
      } else if (currentView === 'age') {
        ageZoomScale = 1;
        ageZoomTx = 0;
        ageZoomTy = 0;
        applyAgeZoom();
        drawAgeLabels();
        drawAgeChart();
      }
    });
  }

  async function init() {
    initTabs();
    initEvents();
    drawAgeLabels();
    try {
      const [extentRes, landRes, ageRes] = await Promise.all([
        fetch('data/extent.json').then((r) => r.json()),
        fetch('data/ne_110m_land.geojson').then((r) => r.json()),
        fetch('data/age-series.json').then((r) => r.json()),
      ]);
      extentData = extentRes;
      landData = landRes;
      ageData = ageRes;
      updateInsights();
      setSeasonalMonth(9);
      await setSeasonalYear(1985);
      setAgeYear(1985);
    } catch (err) {
      console.error(err);
    }
  }

  init();
})();
