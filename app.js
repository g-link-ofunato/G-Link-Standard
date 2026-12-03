window.addEventListener("DOMContentLoaded", () => {
  const areaPageParams = new URLSearchParams(window.location.search);
  const areaReconfigureId = areaPageParams.get("reconfigure") || "";
  const AREA_TRANSFER_DB_NAME = "gLinkAreaTransferDb";
  const AREA_TRANSFER_STORE_NAME = "transfers";

  function openAreaTransferDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("このブラウザは一時引継ぎ保存に対応していません。"));
      const request = indexedDB.open(AREA_TRANSFER_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(AREA_TRANSFER_STORE_NAME)) db.createObjectStore(AREA_TRANSFER_STORE_NAME, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("一時引継ぎ保存を開けませんでした。"));
    });
  }

  async function readAreaTransferData(id) {
    const db = await openAreaTransferDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(AREA_TRANSFER_STORE_NAME, "readonly");
        const request = tx.objectStore(AREA_TRANSFER_STORE_NAME).get(id);
        request.onsuccess = () => resolve(request.result?.data || null);
        request.onerror = () => reject(request.error || new Error("編集内容を読み込めませんでした。"));
      });
    } finally { db.close(); }
  }

  async function deleteAreaTransferData(id) {
    const db = await openAreaTransferDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(AREA_TRANSFER_STORE_NAME, "readwrite");
        tx.objectStore(AREA_TRANSFER_STORE_NAME).delete(id);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("一時データを削除できませんでした。"));
      });
    } finally { db.close(); }
  }
 
  const mapLayers = {
    pale: {
      url: "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
      maxZoom: 18
    },
    std: {
      url: "https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png",
      maxZoom: 18
    },
    photo: {
      url: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg",
      maxZoom: 18
    },
    relief: {
      url: "https://cyberjapandata.gsi.go.jp/xyz/relief/{z}/{x}/{y}.png",
      maxZoom: 15
    },
    hillshade: {
      url: "https://cyberjapandata.gsi.go.jp/xyz/hillshademap/{z}/{x}/{y}.png",
      maxZoom: 16
    }
  };
 
  const map = L.map("map", {
    zoomControl: false,
    zoomSnap: 0.25,
    zoomDelta: 0.25
  }).setView([35.6749, 139.7509], 13);
 
  let currentBaseLayer = null;
  let searchMarker = null;
 
  function setBaseMap(type) {
    const layerInfo = mapLayers[type] || mapLayers.pale;
 
    if (currentBaseLayer) {
      map.removeLayer(currentBaseLayer);
    }
 
    currentBaseLayer = L.tileLayer(layerInfo.url, {
      maxZoom: layerInfo.maxZoom,
      minZoom: 2,
      attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>'
    }).addTo(map);
 
    currentBaseLayer.bringToBack();
  }
 
  const settings = {
    scale: null,
    paper: "A2",
    orientation: "landscape",
    grid: 0,
    mapType: "pale"
  };
 
  let session = {
    locked: false,
    bounds: null,
    center: null,
    zoom: null,
    scale: null,
    scaleLabel: null,
    paper: null,
    orientation: null,
    gridSize: null,
    mapType: null,
    gridCache: null
  };
 
 
 
  const HEADER_STORAGE_KEY = "gLink_header";
 
  function getFormattedNowForHeader() {
    const now = new Date();
    const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
    return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日（${weekdays[now.getDay()]}） ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}　現在`;
  }
 
  function loadSharedHeader() {
    const fallback = {
      dateTime: getFormattedNowForHeader(),
      disasterName: "",
      createdUnit: "",
      coordinateType: "dms"
    };
 
    try {
      const raw = sessionStorage.getItem(HEADER_STORAGE_KEY) || localStorage.getItem(HEADER_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        ...fallback,
        ...parsed,
        dateTime: parsed.dateTime || fallback.dateTime,
        disasterName: parsed.disasterName || "",
        createdUnit: parsed.createdUnit || "",
        coordinateType: parsed.coordinateType || fallback.coordinateType
      };
    } catch (error) {
      console.warn("共通ヘッダー情報を読み込めませんでした。", error);
      return fallback;
    }
  }
 
  function saveSharedHeader(header) {
    const current = loadSharedHeader();
    const next = {
      ...current,
      ...header,
      updatedAt: new Date().toISOString()
    };
    sessionStorage.setItem(HEADER_STORAGE_KEY, JSON.stringify(next));
    localStorage.setItem(HEADER_STORAGE_KEY, JSON.stringify(next));
    return next;
  }
 
  function normalizeCoordinateInputText(value) {
    return String(value || "")
      .replace(/[，、]/g, ",")
      .replace(/[°º˚]/g, "度")
      .replace(/[′’']/g, "分")
      .replace(/[″”\"]/g, "秒")
      .replace(/北緯/g, "N")
      .replace(/南緯/g, "S")
      .replace(/東経/g, "E")
      .replace(/西経/g, "W")
      .replace(/北/g, "N")
      .replace(/南/g, "S")
      .replace(/東/g, "E")
      .replace(/西/g, "W")
      .replace(/\s+/g, " ")
      .trim();
  }
 
  function parseSingleCoordinate(text, axis) {
    const raw = normalizeCoordinateInputText(text);
    if (!raw) return null;
 
    const upper = raw.toUpperCase();
    const directionMatch = upper.match(/[NSEW]/);
    const direction = directionMatch ? directionMatch[0] : "";
    const numberMatches = upper.match(/[+-]?\d+(?:\.\d+)?/g);
    if (!numberMatches || numberMatches.length === 0) return null;
 
    let value;
    const hasDmsSymbol = /度|分|秒/.test(upper);
    const looksDms = hasDmsSymbol || numberMatches.length >= 3;
 
    if (looksDms) {
      const degreesRaw = Number(numberMatches[0]);
      const minutes = Number(numberMatches[1] || 0);
      const seconds = Number(numberMatches[2] || 0);
      if (![degreesRaw, minutes, seconds].every(Number.isFinite)) return null;
      if (minutes < 0 || minutes >= 60 || seconds < 0 || seconds >= 60) return null;
      const sign = degreesRaw < 0 || direction === "S" || direction === "W" ? -1 : 1;
      value = sign * (Math.abs(degreesRaw) + minutes / 60 + seconds / 3600);
    } else {
      value = Number(numberMatches[0]);
      if (!Number.isFinite(value)) return null;
      if (direction === "S" || direction === "W") value = -Math.abs(value);
      if (direction === "N" || direction === "E") value = Math.abs(value);
    }
 
    const limit = axis === "lat" ? 90 : 180;
    if (value < -limit || value > limit) return null;
    return value;
  }
 
  function parseLatLngInput(value) {
    const normalized = normalizeCoordinateInputText(value);
    if (!normalized) return null;
 
    if (normalized.includes(",")) {
      const parts = normalized.split(",").map(v => v.trim()).filter(Boolean);
      if (parts.length !== 2) return null;
      const lat = parseSingleCoordinate(parts[0], "lat");
      const lng = parseSingleCoordinate(parts[1], "lng");
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    }
 
    const numbers = normalized.match(/[+-]?\d+(?:\.\d+)?/g);
    if (!numbers) return null;
 
    if (numbers.length === 2) {
      const lat = parseSingleCoordinate(numbers[0], "lat");
      const lng = parseSingleCoordinate(numbers[1], "lng");
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    }
 
    if (numbers.length >= 6) {
      const lat = parseSingleCoordinate(`${numbers[0]}度${numbers[1]}分${numbers[2]}秒`, "lat");
      const lng = parseSingleCoordinate(`${numbers[3]}度${numbers[4]}分${numbers[5]}秒`, "lng");
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    }
 
    return null;
  }
 

  function formatDms(value, axis) {
    const absolute = Math.abs(Number(value));
    let degrees = Math.floor(absolute);
    let minutesFloat = (absolute - degrees) * 60;
    let minutes = Math.floor(minutesFloat);
    let seconds = (minutesFloat - minutes) * 60;

    seconds = Math.round(seconds * 100) / 100;
    if (seconds >= 60) {
      seconds = 0;
      minutes += 1;
    }
    if (minutes >= 60) {
      minutes = 0;
      degrees += 1;
    }

    const suffix = axis === "lat" ? (value < 0 ? "S" : "N") : (value < 0 ? "W" : "E");
    return `${degrees}度${String(minutes).padStart(2, "0")}分${seconds.toFixed(2).padStart(5, "0")}秒${suffix}`;
  }

  function formatLatLngPair(lat, lng) {
    return `${formatDms(lat, "lat")}, ${formatDms(lng, "lng")}`;
  }

  let areaCoordinateSearchMode = "dms";

  function formatAreaDmsDigitMask(rawValue, axis) {
    const digits = String(rawValue || "").replace(/\D/g, "");
    const maxLength = axis === "lat" ? 8 : 9;
    const normalized = digits.slice(0, maxLength).padEnd(maxLength, "0");
    const degreeLength = axis === "lat" ? 2 : 3;
    return `${normalized.slice(0, degreeLength)}度${normalized.slice(degreeLength, degreeLength + 2)}分${normalized.slice(degreeLength + 2, degreeLength + 4)}.${normalized.slice(degreeLength + 4, degreeLength + 6)}秒`;
  }

  function getAreaDmsRawDigits(input, axis) {
    if (!input) return "";
    const maxLength = axis === "lat" ? 8 : 9;
    return String(input.dataset.rawDigits || "").replace(/\D/g, "").slice(0, maxLength);
  }

  function renderAreaDmsMaskedInput(input, axis) {
    if (!input) return;
    input.value = formatAreaDmsDigitMask(getAreaDmsRawDigits(input, axis), axis);
  }

  function setupAreaDmsMaskedInput(input, axis) {
    if (!input) return;
    input.dataset.rawDigits = "";
    renderAreaDmsMaskedInput(input, axis);

    input.addEventListener("keydown", event => {
      if (event.ctrlKey || event.metaKey) return;
      const maxLength = axis === "lat" ? 8 : 9;
      let raw = getAreaDmsRawDigits(input, axis);

      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        if (raw.length < maxLength) raw += event.key;
        input.dataset.rawDigits = raw;
        renderAreaDmsMaskedInput(input, axis);
        return;
      }

      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        input.dataset.rawDigits = raw.slice(0, -1);
        renderAreaDmsMaskedInput(input, axis);
        return;
      }

      if (["Tab", "Enter", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
    });

    input.addEventListener("paste", event => {
      event.preventDefault();
      const maxLength = axis === "lat" ? 8 : 9;
      const pasted = (event.clipboardData?.getData("text") || "").replace(/\D/g, "").slice(0, maxLength);
      input.dataset.rawDigits = pasted;
      renderAreaDmsMaskedInput(input, axis);
    });

    input.addEventListener("focus", () => {
      requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
    });
  }

  function parseAreaMaskedDmsInput(input, axis) {
    const raw = getAreaDmsRawDigits(input, axis);
    const expectedLength = axis === "lat" ? 8 : 9;
    if (raw.length !== expectedLength) return null;

    const degreeLength = axis === "lat" ? 2 : 3;
    const degrees = Number(raw.slice(0, degreeLength));
    const minutes = Number(raw.slice(degreeLength, degreeLength + 2));
    const secondsWhole = Number(raw.slice(degreeLength + 2, degreeLength + 4));
    const secondsDecimal = Number(raw.slice(degreeLength + 4, degreeLength + 6));
    const seconds = secondsWhole + secondsDecimal / 100;
    const degreeLimit = axis === "lat" ? 90 : 180;

    if (![degrees, minutes, seconds].every(Number.isFinite)) return null;
    if (degrees > degreeLimit || minutes >= 60 || seconds >= 60) return null;
    return degrees + minutes / 60 + seconds / 3600;
  }

  function setAreaCoordinateSearchMode(mode) {
    areaCoordinateSearchMode = mode === "decimal" ? "decimal" : "dms";
    if (areaCoordDmsInputs) areaCoordDmsInputs.hidden = areaCoordinateSearchMode !== "dms";
    if (areaCoordDecimalInputs) areaCoordDecimalInputs.hidden = areaCoordinateSearchMode !== "decimal";
    if (areaCoordModeDmsBtn) areaCoordModeDmsBtn.classList.toggle("active", areaCoordinateSearchMode === "dms");
    if (areaCoordModeDecimalBtn) areaCoordModeDecimalBtn.classList.toggle("active", areaCoordinateSearchMode === "decimal");

    const dmsActionRow = areaCoordLngDmsInput?.closest(".areaCoordInputLine");
    const decimalActionRow = areaCoordLngDecimalInput?.closest(".areaCoordInputLine");
    [dmsActionRow, decimalActionRow].forEach(row => row?.classList.remove("areaCoordInputLineWithAction"));
    const activeActionRow = areaCoordinateSearchMode === "decimal" ? decimalActionRow : dmsActionRow;
    if (activeActionRow && coordinateSearchBtn) {
      activeActionRow.classList.add("areaCoordInputLineWithAction");
      activeActionRow.appendChild(coordinateSearchBtn);
    }
    updateLayoutMetrics();
  }

  function setupAreaCoordinateSearchInputs() {
    setupAreaDmsMaskedInput(areaCoordLatDmsInput, "lat");
    setupAreaDmsMaskedInput(areaCoordLngDmsInput, "lng");
    areaCoordModeDmsBtn?.addEventListener("click", () => setAreaCoordinateSearchMode("dms"));
    areaCoordModeDecimalBtn?.addEventListener("click", () => setAreaCoordinateSearchMode("decimal"));
    [areaCoordLatDmsInput, areaCoordLngDmsInput, areaCoordLatDecimalInput, areaCoordLngDecimalInput].forEach(input => {
      input?.addEventListener("keydown", event => {
        if (event.key === "Enter") searchCoordinateLocation();
      });
    });
    setAreaCoordinateSearchMode("dms");
  }

  const frame = document.getElementById("printFrame");
  const currentScale = document.getElementById("currentScale");
 
  const paper = document.getElementById("paper");
  const orientation = document.getElementById("orientation");
  const grid = document.getElementById("grid");
  const mapType = document.getElementById("mapType");
 
  const searchBox = document.getElementById("searchBox");
  const searchBtn = document.getElementById("searchBtn");
  const areaCoordModeDmsBtn = document.getElementById("areaCoordModeDmsBtn");
  const areaCoordModeDecimalBtn = document.getElementById("areaCoordModeDecimalBtn");
  const areaCoordDmsInputs = document.getElementById("areaCoordDmsInputs");
  const areaCoordDecimalInputs = document.getElementById("areaCoordDecimalInputs");
  const areaCoordLatDmsInput = document.getElementById("areaCoordLatDmsInput");
  const areaCoordLngDmsInput = document.getElementById("areaCoordLngDmsInput");
  const areaCoordLatDecimalInput = document.getElementById("areaCoordLatDecimalInput");
  const areaCoordLngDecimalInput = document.getElementById("areaCoordLngDecimalInput");
  const coordinateSearchBtn = document.getElementById("coordinateSearchBtn");
  const commitBtn = document.getElementById("commitSessionBtn");
  const toolbar = document.getElementById("toolbar");
  const diagnosticBody = document.getElementById("areaDiagnosticBody");
 
  let gridLayer = null;
  let lastSearchMode = "住所・名称検索のみ";
  let lastSearchKeyword = "";
  let lastSearchResult = "未実行";

  function updateLayoutMetrics() {
    const toolbarHeight = toolbar ? Math.ceil(toolbar.getBoundingClientRect().height) : 82;
    document.documentElement.style.setProperty("--toolbar-height", toolbarHeight + "px");

    window.requestAnimationFrame(() => {
      map.invalidateSize(false);
      updatePrintFrame();
      updateDiagnostic();
    });
  }

  function updateDiagnostic() {
    if (!diagnosticBody) return;

    const toolbarHeight = toolbar ? Math.round(toolbar.getBoundingClientRect().height) : 0;
    const mapRect = map.getContainer().getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();

    const diagnosticLines = [
      `サイズ選択：${paper ? paper.options[paper.selectedIndex]?.textContent + "（" + paper.value + "）" : "取得不可"}`,
      `赤枠内部サイズ：${frame ? (frame.dataset.paper || "未設定") + " / " + (frame.dataset.orientation || "未設定") : "取得不可"}`,
      `グリッド選択：${grid ? grid.value : "取得不可"}m`,
      `検索モード：${lastSearchMode}`,
      `検索語：${lastSearchKeyword || "未入力"}`,
      `検索結果：${lastSearchResult}`,
      `画面：${window.innerWidth} × ${window.innerHeight}px`,
      `ツールバー高さ：${toolbarHeight}px`,
      `地図領域：${Math.round(mapRect.width)} × ${Math.round(mapRect.height)}px`,
      `赤枠：${Math.round(frameRect.width)} × ${Math.round(frameRect.height)}px`
    ];
    diagnosticBody.replaceChildren();
    diagnosticLines.forEach((entry, index) => {
      diagnosticBody.append(document.createTextNode(String(entry)));
      if (index < diagnosticLines.length - 1) diagnosticBody.append(document.createElement("br"));
    });
  }
 
  function roundScaleDenominator(value) {
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }
 
    if (value < 10000) {
      return Math.round(value / 100) * 100;
    }
 
    if (value < 100000) {
      return Math.round(value / 1000) * 1000;
    }
 
    return Math.round(value / 10000) * 10000;
  }
 
  function calculateCurrentScale() {
    const center = map.getCenter();
    const zoom = map.getZoom();
    const latitudeRadians = center.lat * Math.PI / 180;
 
    const metersPerPixel =
      156543.03392 * Math.cos(latitudeRadians) / Math.pow(2, zoom);
 
    const assumedDpi = 96;
    const denominator = metersPerPixel * assumedDpi / 0.0254;
 
    return roundScaleDenominator(denominator);
  }
 
  function formatScaleLabel(denominator) {
    if (!denominator) {
      return "縮尺：約1/-";
    }
 
    return "縮尺：約1/" + denominator.toLocaleString("ja-JP");
  }
 
  function updateScaleDisplay() {
    const denominator = calculateCurrentScale();
    settings.scale = denominator;
 
    if (currentScale) {
      currentScale.textContent = formatScaleLabel(denominator);
    }
  }
 
  function updatePrintFrame() {
    const paperSize = {
      A0: { w: 1189, h: 841, label: "極大", ratio: 1.00 },
      A1: { w: 841, h: 594, label: "大", ratio: 0.82 },
      A2: { w: 594, h: 420, label: "中", ratio: 0.66 },
      A3: { w: 420, h: 297, label: "小", ratio: 0.53 },
      A4: { w: 297, h: 210, label: "極小", ratio: 0.43 }
    };

    const selectedPaper = paperSize[settings.paper] || paperSize.A2;
    let paperWidth = selectedPaper.w;
    let paperHeight = selectedPaper.h;

    if (settings.orientation === "portrait") {
      [paperWidth, paperHeight] = [paperHeight, paperWidth];
    }

    const mapRect = map.getContainer().getBoundingClientRect();
    const maxWidth = Math.max(180, mapRect.width * 0.9);
    const maxHeight = Math.max(140, mapRect.height * 0.86);

    // Build022.6:
    // A判サイズは縦横比が同じため、単純に「画面内最大」で合わせると
    // 極大〜極小の赤枠がすべて同じ表示サイズになる。
    // そのため、A0を基準に画面へ収める比率を作り、選択サイズごとの相対倍率を残す。
    let baseWidth = paperSize.A0.w;
    let baseHeight = paperSize.A0.h;
    if (settings.orientation === "portrait") {
      [baseWidth, baseHeight] = [baseHeight, baseWidth];
    }
    const baseFitRatio = Math.min(maxWidth / baseWidth, maxHeight / baseHeight);
    const selectedRatio = selectedPaper.ratio || 0.66;
    const fitRatio = baseFitRatio * selectedRatio;

    const width = Math.max(120, Math.round(baseWidth * fitRatio));
    const height = Math.max(90, Math.round(baseHeight * fitRatio));

    frame.style.setProperty("--print-frame-width", width + "px");
    frame.style.setProperty("--print-frame-height", height + "px");
    frame.style.width = width + "px";
    frame.style.height = height + "px";
    frame.dataset.paper = settings.paper;
    frame.dataset.paperLabel = selectedPaper.label;
    frame.dataset.orientation = settings.orientation;

    updateDiagnostic();
  }
 
 
  function normalizePlaceSearchText(value) {
    return String(value || "").normalize("NFKC").toLowerCase().replace(/[\s　・,，.。\-ー―‐]/g, "");
  }

  function placeSearchScore(keyword, label) {
    const q = normalizePlaceSearchText(keyword);
    const t = normalizePlaceSearchText(label);
    if (!q || !t) return 0;
    if (t === q) return 1000;
    if (t.startsWith(q)) return 800 - Math.min(200, t.length - q.length);
    if (t.includes(q)) return 600 - Math.min(200, t.length - q.length);
    const parts = String(keyword).normalize("NFKC").split(/[\s　]+/).filter(Boolean);
    return parts.reduce((score, part) => score + (t.includes(normalizePlaceSearchText(part)) ? 80 : 0), 0);
  }

  async function fetchPlaceCandidates(keyword) {
    const candidates = [];

    // 施設・建物名称に強いOpenStreetMap名称検索を優先する。
    try {
      const osmUrl = "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=jp&limit=5&addressdetails=1&accept-language=ja&q=" + encodeURIComponent(keyword);
      const response = await fetch(osmUrl, { headers: { "Accept": "application/json" } });
      if (response.ok) {
        const rows = await response.json();
        (Array.isArray(rows) ? rows : []).forEach(row => {
          const lat = Number(row.lat);
          const lng = Number(row.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
          candidates.push({
            lat, lng,
            label: row.display_name || row.name || keyword,
            source: "OpenStreetMap"
          });
        });
      }
    } catch (error) {
      console.warn("OpenStreetMap名称検索に失敗しました。", error);
    }

    // 住所・地名検索は従来の国土地理院検索も併用する。
    try {
      const gsiUrl = "https://msearch.gsi.go.jp/address-search/AddressSearch?q=" + encodeURIComponent(keyword);
      const response = await fetch(gsiUrl);
      if (response.ok) {
        const rows = await response.json();
        (Array.isArray(rows) ? rows : []).slice(0, 5).forEach(row => {
          const coordinates = row?.geometry?.coordinates;
          const lng = Number(coordinates?.[0]);
          const lat = Number(coordinates?.[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
          candidates.push({
            lat, lng,
            label: row?.properties?.title || keyword,
            source: "国土地理院"
          });
        });
      }
    } catch (error) {
      console.warn("国土地理院住所検索に失敗しました。", error);
    }

    const unique = [];
    const seen = new Set();
    candidates
      .sort((a, b) => placeSearchScore(keyword, b.label) - placeSearchScore(keyword, a.label))
      .forEach(item => {
        const key = `${item.lat.toFixed(5)},${item.lng.toFixed(5)}`;
        if (seen.has(key)) return;
        seen.add(key);
        unique.push(item);
      });
    return unique.slice(0, 8);
  }

  function selectPlaceCandidate(keyword, candidates) {
    if (candidates.length === 1) return candidates[0];
    const lines = candidates.map((item, index) => `${index + 1}：${item.label}\n　検索元：${item.source}`);
    const answer = prompt(
      `「${keyword}」の検索候補です。\n移動する候補番号を入力してください。\n\n${lines.join("\n\n")}`,
      "1"
    );
    if (answer === null) return null;
    const index = Number(String(answer).trim()) - 1;
    if (!Number.isInteger(index) || !candidates[index]) {
      alert("候補番号が正しくありません。地図は移動していません。");
      return null;
    }
    return candidates[index];
  }

  async function searchLocation() {
    const keyword = searchBox.value.trim();
    lastSearchMode = "名称・住所検索（候補選択）";
    lastSearchKeyword = keyword;
    lastSearchResult = "検索開始";
    updateDiagnostic();

    if (!keyword) {
      lastSearchResult = "未入力";
      updateDiagnostic();
      alert("検索する地名・施設名・住所を入力してください。");
      return;
    }

    try {
      const candidates = await fetchPlaceCandidates(keyword);
      if (candidates.length === 0) {
        lastSearchResult = "該当なし";
        updateDiagnostic();
        alert("検索結果が見つかりませんでした。住所を詳しく入力するか、座標検索を使用してください。");
        return;
      }

      const result = selectPlaceCandidate(keyword, candidates);
      if (!result) {
        lastSearchResult = "候補選択を中止";
        updateDiagnostic();
        return;
      }

      map.setView([result.lat, result.lng], 16);

      if (searchMarker) map.removeLayer(searchMarker);
      searchMarker = L.marker([result.lat, result.lng]).addTo(map);
      searchMarker.bindPopup(`${result.label}<br><small>検索元：${result.source}</small>`).openPopup();
      const displayedMarker = searchMarker;
      window.setTimeout(() => {
        if (searchMarker !== displayedMarker) return;
        map.removeLayer(displayedMarker);
        searchMarker = null;
      }, 5000);

      lastSearchResult = `${result.label}（${result.source}）`;
      updateDiagnostic();
    } catch (error) {
      lastSearchResult = "エラー";
      updateDiagnostic();
      alert("検索中にエラーが発生しました。通信状況を確認してください。");
      console.error(error);
    }
  }
 
  function searchCoordinateLocation() {
    lastSearchMode = "座標検索";
    lastSearchResult = "検索開始";
    updateDiagnostic();

    let parsed = null;
    if (areaCoordinateSearchMode === "dms") {
      const lat = parseAreaMaskedDmsInput(areaCoordLatDmsInput, "lat");
      const lng = parseAreaMaskedDmsInput(areaCoordLngDmsInput, "lng");
      lastSearchKeyword = `${areaCoordLatDmsInput?.value || ""}, ${areaCoordLngDmsInput?.value || ""}`;
      if (Number.isFinite(lat) && Number.isFinite(lng)) parsed = { lat, lng };
      if (!parsed) {
        lastSearchResult = "形式エラー";
        updateDiagnostic();
        alert("度分秒の入力を確認してください。\n緯度は8桁（00度00分00.00秒）、経度は9桁（000度00分00.00秒）で入力してください。\n分・秒は00～59の範囲です。");
        return;
      }
    } else {
      const latText = String(areaCoordLatDecimalInput?.value || "").trim();
      const lngText = String(areaCoordLngDecimalInput?.value || "").trim();
      lastSearchKeyword = `${latText}, ${lngText}`;
      if (!latText || !lngText) {
        lastSearchResult = "未入力";
        updateDiagnostic();
        alert("緯度と経度を入力してください。");
        return;
      }
      const lat = parseSingleCoordinate(latText, "lat");
      const lng = parseSingleCoordinate(lngText, "lng");
      if (Number.isFinite(lat) && Number.isFinite(lng)) parsed = { lat, lng };
      if (!parsed) {
        lastSearchResult = "形式エラー";
        updateDiagnostic();
        alert("10進法の座標を確認してください。\n例：緯度 39.070094、経度 141.709600");
        return;
      }
    }

    const { lat, lng } = parsed;
    map.setView([lat, lng], 15);

    if (searchMarker) map.removeLayer(searchMarker);
    searchMarker = L.marker([lat, lng]).addTo(map);
    searchMarker.bindPopup(`座標検索<br>${formatLatLngPair(lat, lng)}`).openPopup();

    lastSearchResult = formatLatLngPair(lat, lng);
    updateDiagnostic();
  }

  searchBtn.addEventListener("click", searchLocation);
  coordinateSearchBtn.addEventListener("click", searchCoordinateLocation);
 
  searchBox.addEventListener("keydown", (e) => {
    if (e.key === "Enter") searchLocation();
  });

 
  commitBtn.addEventListener("click", async () => {
 
    updateScaleDisplay();
 
    const rect = frame.getBoundingClientRect();
    const mapRect = map.getContainer().getBoundingClientRect();
 
    const left = rect.left - mapRect.left;
    const top = rect.top - mapRect.top;
    const right = left + rect.width;
    const bottom = top + rect.height;
 
    const southWest = map.containerPointToLatLng([left, bottom]);
    const northEast = map.containerPointToLatLng([right, top]);
 
    session.bounds = L.latLngBounds(southWest, northEast);
 
    session.center = session.bounds.getCenter();
    session.zoom = map.getZoom();
 
    session.frameWidth = frame.offsetWidth;
    session.frameHeight = frame.offsetHeight;
 
    session.scale = settings.scale;
    session.scaleLabel = formatScaleLabel(settings.scale);
    session.paper = paper.value;
    session.orientation = orientation.value;
    session.gridSize = parseInt(grid.value, 10);
    session.mapType = mapType.value;
 
    session.locked = true;
    session.gridCache = generateGridCache();
    session.header = saveSharedHeader(loadSharedHeader());
 
    const result = confirm("災害エリアを確定しますか？");
 
    if (!result) {
      return;
    }
 
    const disasterSessionJson = JSON.stringify(session);
    sessionStorage.setItem("disasterSession", disasterSessionJson);
    // Build021 Web公開対応：
    // Cloudflare Pages等で fixed.html を新しいタブで開く場合、
    // ブラウザによって sessionStorage が新規タブへ引き継がれないことがある。
    // その対策として localStorage にも同じ作業状態を退避し、
    // fixed.html 側で fallback 復元できるようにする。
    try {
      localStorage.setItem("disasterSession", disasterSessionJson);
      localStorage.setItem("glinkLastSessionSavedAt", new Date().toISOString());
    } catch (error) {
      console.warn("G-Link作業状態のバックアップ保存に失敗しました。", error);
    }
 
    if (areaReconfigureId) {
      const fixedWindow = window.open("about:blank", "_blank");
      if (!fixedWindow) {
        alert("新しい指揮本部モードを開けませんでした。ブラウザのポップアップ許可を確認してください。");
        return;
      }
      try {
        const transferData = await readAreaTransferData(areaReconfigureId);
        if (!transferData || transferData.format !== "glink") throw new Error("引継ぎ対象の編集データが見つかりませんでした。");
        const nextData = {
          ...transferData,
          savedAt: new Date().toISOString(),
          session: {
            ...(transferData.session || {}),
            ...session,
            header: transferData.session?.header || session.header,
            coordinateType: transferData.session?.coordinateType || transferData.coordinateType || "dms"
          },
          bounds: session.bounds,
          gridSize: session.gridSize,
          mapType: session.mapType,
          areaReconfiguration: {
            ...(transferData.areaReconfiguration || {}),
            completedAt: new Date().toISOString(),
            targetBounds: session.bounds
          }
        };
        const nextJson = JSON.stringify(nextData);
        fixedWindow.sessionStorage.setItem("disasterSession", JSON.stringify(nextData.session));
        fixedWindow.sessionStorage.setItem("gLink_pendingRestoreData", nextJson);
        fixedWindow.sessionStorage.setItem("gLink_workingData", nextJson);
        fixedWindow.sessionStorage.setItem("gLink_returnFromSaveCenter", "1");
        fixedWindow.location.replace("fixed.html?restore=glink&reconfigured=1");
        await deleteAreaTransferData(areaReconfigureId);
      } catch (error) {
        try { fixedWindow.close(); } catch (closeError) {}
        console.error("災害エリア再設定データの復元準備に失敗しました。", error);
        alert(`災害エリア再設定データの復元準備に失敗しました。\n${error?.message || error}`);
      }
      return;
    }

    window.open("fixed.html", "_blank");
 
  });
 
  function generateGridCache() {
    if (session.gridSize === 0) {
      return [];
    }
 
    const meterPerLat = 111320;
    const baseLat = map.getCenter().lat;
 
    const latStep = session.gridSize / meterPerLat;
    const lngStep =
      session.gridSize /
      (111320 * Math.cos(baseLat * Math.PI / 180));
 
    const b = map.getBounds();
    const lines = [];
 
    const startLng =
      Math.floor(b.getWest() / lngStep) * lngStep;
 
    const startLat =
      Math.floor(b.getSouth() / latStep) * latStep;
 
    for (let lng = startLng; lng <= b.getEast(); lng += lngStep) {
      lines.push({
        coords: [
          [b.getSouth(), lng],
          [b.getNorth(), lng]
        ]
      });
    }
 
    for (let lat = startLat; lat <= b.getNorth(); lat += latStep) {
      lines.push({
        coords: [
          [lat, b.getWest()],
          [lat, b.getEast()]
        ]
      });
    }
 
    return lines;
  }
 
  function updateGrid() {
    if (settings.grid === 0) {
      if (gridLayer) {
        map.removeLayer(gridLayer);
      }
 
      gridLayer = null;
      return;
    }
 
    const meterPerLat = 111320;
    const baseLat = map.getCenter().lat;
 
    const latStep = settings.grid / meterPerLat;
    const lngStep =
      settings.grid /
      (111320 * Math.cos(baseLat * Math.PI / 180));
 
    if (gridLayer) {
      map.removeLayer(gridLayer);
    }
 
    gridLayer = L.layerGroup().addTo(map);
 
    const b = map.getBounds();
 
    const startLng =
      Math.floor(b.getWest() / lngStep) * lngStep;
 
    const startLat =
      Math.floor(b.getSouth() / latStep) * latStep;
 
    for (let lng = startLng; lng <= b.getEast(); lng += lngStep) {
      gridLayer.addLayer(
        L.polyline(
          [[b.getSouth(), lng], [b.getNorth(), lng]],
          {
            color: "#888",
            weight: 1,
            opacity: 0.5,
            interactive: false
          }
        )
      );
    }
 
    for (let lat = startLat; lat <= b.getNorth(); lat += latStep) {
      gridLayer.addLayer(
        L.polyline(
          [[lat, b.getWest()], [lat, b.getEast()]],
          {
            color: "#888",
            weight: 1,
            opacity: 0.5,
            interactive: false
          }
        )
      );
    }
  }
 
  function sync() {
    settings.paper = paper.value;
    settings.orientation = orientation.value;
    settings.grid = parseInt(grid.value, 10);
    settings.mapType = mapType.value;
 
    setBaseMap(settings.mapType);
    updateScaleDisplay();
    updatePrintFrame();
    updateGrid();
    updateDiagnostic();
  }
 
  paper.addEventListener("change", sync);
  orientation.addEventListener("change", sync);
  grid.addEventListener("change", sync);
  mapType.addEventListener("change", sync);

  if (window.ResizeObserver && toolbar) {
    const toolbarObserver = new ResizeObserver(updateLayoutMetrics);
    toolbarObserver.observe(toolbar);
  }

  window.addEventListener("resize", updateLayoutMetrics);
  window.addEventListener("orientationchange", () => {
    window.setTimeout(updateLayoutMetrics, 250);
  });
 
  map.on("moveend zoomend", () => {
    updateScaleDisplay();
    updateGrid();
    updateDiagnostic();
  });
 
  setupAreaCoordinateSearchInputs();
  setBaseMap(settings.mapType);
  updateLayoutMetrics();
  updateScaleDisplay();
  updatePrintFrame();
  updateGrid();
  updateDiagnostic();
 
});
