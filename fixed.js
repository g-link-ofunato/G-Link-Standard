window.addEventListener("DOMContentLoaded", () => {
  const GLINK_RESTORE_DIAG_KEY = "gLink_restoreDiagnostics";

  function glinkDiagStorageSnapshot() {
    const keys = [
      "disasterSession",
      "gLink_pendingRestoreData",
      "gLink_workingData",
      "gLink_returnBackupData",
      "gLink_returnFromSaveCenter",
      "gLink_saveCenterData",
      "gLink_header",
      "gLink_launcherHeader"
    ];
    const snapshot = {};
    keys.forEach(key => {
      let sessionBytes = 0;
      let localBytes = 0;
      try { sessionBytes = (sessionStorage.getItem(key) || "").length; } catch (e) {}
      try { localBytes = (localStorage.getItem(key) || "").length; } catch (e) {}
      snapshot[key] = { sessionBytes, localBytes };
    });
    return snapshot;
  }

  function glinkDiagSummarizeData(data) {
    return {
      format: data?.format || "",
      build: data?.build || "",
      savedAt: data?.savedAt || "",
      hasSession: !!data?.session,
      mapType: data?.session?.mapType || data?.mapType || "",
      gridSize: data?.session?.gridSize ?? data?.gridSize ?? "",
      center: data?.session?.center || null,
      zoom: data?.session?.zoom ?? null,
      bounds: !!(data?.session?.bounds || data?.bounds),
      pins: Array.isArray(data?.pins) ? data.pins.length : 0,
      drawings: Array.isArray(data?.drawings) ? data.drawings.length : 0,
      texts: Array.isArray(data?.texts) ? data.texts.length : 0,
      tracks: Array.isArray(data?.tracks) ? data.tracks.length : 0,
      measurements: Array.isArray(data?.measurements) ? data.measurements.length : 0,
      activityHistory: Array.isArray(data?.activityHistory) ? data.activityHistory.length : 0
    };
  }

  function glinkDiagLog(event, details = {}) {
    const entry = {
      time: new Date().toLocaleString("ja-JP", { hour12: false }),
      page: "fixed.html",
      build: "Build026.0-RESTORE-COMPLETE",
      event,
      details
    };
    try {
      const raw = sessionStorage.getItem(GLINK_RESTORE_DIAG_KEY) || localStorage.getItem(GLINK_RESTORE_DIAG_KEY) || "[]";
      const list = JSON.parse(raw);
      list.push(entry);
      const trimmed = list.slice(-80);
      const json = JSON.stringify(trimmed);
      sessionStorage.setItem(GLINK_RESTORE_DIAG_KEY, json);
      localStorage.setItem(GLINK_RESTORE_DIAG_KEY, json);
    } catch (error) {
      // 診断ログの保存失敗で本体処理を止めない。
    }
    try { console.info("[G-Link Restore]", entry); } catch (error) {}
  }
 
  glinkDiagLog("fixed.js loaded", { href: location.href, storage: glinkDiagStorageSnapshot() });
  const restoreParams = new URLSearchParams(window.location.search);
  function hasPendingGlinkRestoreData() {
    try {
      const raw = sessionStorage.getItem("gLink_pendingRestoreData") || localStorage.getItem("gLink_pendingRestoreData");
      if (!raw) return false;
      const data = JSON.parse(raw);
      return !!(data && data.format === "glink");
    } catch (error) {
      return false;
    }
  }
  // Build026.0: Cloudflare Pages の clean URL やリダイレクトで ?restore=glink が消えても、
  // pendingRestoreData が存在すれば .glink復元モードとして扱う。
  const isGlinkRestoreMode = restoreParams.get("restore") === "glink" || restoreParams.get("glink") === "1" || hasPendingGlinkRestoreData();

  function readPendingGlinkRestoreStartup() {
    try {
      // Build025.3: .glink復元モードでは、古いworkingData/saveCenterDataを絶対に参照しない。
      // ここで参照するのは、起動ページまたは保存センターが直前にセットした pendingRestoreData のみ。
      const pendingRaw = sessionStorage.getItem("gLink_pendingRestoreData")
        || localStorage.getItem("gLink_pendingRestoreData");
      if (!pendingRaw) {
        glinkDiagLog("fixed pending restore missing", { storage: glinkDiagStorageSnapshot() });
        return null;
      }
      const pending = JSON.parse(pendingRaw);
      const valid = pending && pending.format === "glink" ? pending : null;
      glinkDiagLog("fixed pending restore read", { summary: glinkDiagSummarizeData(valid), bytes: pendingRaw.length });
      return valid;
    } catch (error) {
      console.warn(".glink復元データの読込準備に失敗しました。", error);
      glinkDiagLog("fixed pending restore parse failed", { message: error?.message || String(error), storage: glinkDiagStorageSnapshot() });
      return null;
    }
  }

  const startupGlinkRestoreData = isGlinkRestoreMode ? readPendingGlinkRestoreStartup() : null;
  let sessionData = null;

  // Build024.6: .glink復元時は既存のdisasterSessionを優先しない。
  // 古い初期セッションがlocalStorageに残っていると保存時と違う初期ページが開くため、
  // pendingRestoreData内のsessionを最優先で初期化する。
  if (startupGlinkRestoreData && startupGlinkRestoreData.session) {
    sessionData = JSON.stringify(startupGlinkRestoreData.session);
    try {
      sessionStorage.setItem("disasterSession", sessionData);
      localStorage.setItem("disasterSession", sessionData);
      sessionStorage.setItem("gLink_returnFromSaveCenter", "1");
      sessionStorage.setItem("gLink_workingData", JSON.stringify(startupGlinkRestoreData));
      glinkDiagLog("fixed startup session replaced from glink", { session: startupGlinkRestoreData.session, storage: glinkDiagStorageSnapshot() });
    } catch (error) {
      console.warn(".glink復元セッションの一時保存に失敗しました。", error);
    }
  } else {
    sessionData = sessionStorage.getItem("disasterSession");
  }

  // Build021 Web公開対応：
  // Cloudflare Pages等で fixed.html を新しいタブで開いた場合、
  // sessionStorage が引き継がれず「災害情報が見つかりません」となることがある。
  // エリア選択時に localStorage へ退避した作業状態を fallback として復元する。
  if (!sessionData) {
    try {
      sessionData = localStorage.getItem("disasterSession");
      if (sessionData) sessionStorage.setItem("disasterSession", sessionData);
    } catch (error) {
      console.warn("G-Link作業状態の復元に失敗しました。", error);
    }
  }

  // Build024.6: 起動ページまたは保存センターから .glink を開いた場合、
  // disasterSession が未作成でも .glink 内の session を初期表示に使用する。
  if (!sessionData) {
    try {
      const pendingRaw = isGlinkRestoreMode
        ? (sessionStorage.getItem("gLink_pendingRestoreData") || localStorage.getItem("gLink_pendingRestoreData"))
        : (sessionStorage.getItem("gLink_workingData") || localStorage.getItem("gLink_workingData"));
      if (pendingRaw) {
        const pending = JSON.parse(pendingRaw);
        if (pending && pending.format === "glink" && pending.session) {
          sessionData = JSON.stringify(pending.session);
          sessionStorage.setItem("disasterSession", sessionData);
          if (!isGlinkRestoreMode) localStorage.setItem("disasterSession", sessionData);
          sessionStorage.setItem("gLink_returnFromSaveCenter", "1");
          sessionStorage.setItem("gLink_workingData", JSON.stringify(pending));
          glinkDiagLog("fixed session created from glink data", { restoreMode: isGlinkRestoreMode, summary: glinkDiagSummarizeData(pending) });
        }
      }
    } catch (error) {
      console.warn(".glink復元データから初期セッションを作成できませんでした。", error);
      glinkDiagLog("fixed session create from glink failed", { message: error?.message || String(error) });
    }
  }

  if (!sessionData) {
    alert("災害情報が見つかりません。起動画面からエリアを確定し直してください。");
    window.location.href = "index.html";
    return;
  }
 
  const session = JSON.parse(sessionData);

  // Build017 保存センター復元安定化：
  // 保存センター経由で戻る場合、bounds が Leaflet形式（_southWest/_northEast）ではなく
  // 保存ファイル形式（southWest/northEast）になっていることがある。
  // そのまま初期表示処理で _southWest を参照すると fixed.js が途中停止し、
  // 復元処理まで到達できないため、起動直後に両形式へ対応させる。
  function normalizePlainPointForStartup(point) {
    if (!point) return null;
    const lat = Number(point.lat);
    const lng = Number(point.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
  }

  function normalizePlainBoundsForStartup(bounds) {
    if (!bounds) return null;
    const sw = normalizePlainPointForStartup(bounds._southWest || bounds.southWest);
    const ne = normalizePlainPointForStartup(bounds._northEast || bounds.northEast);
    if (!sw || !ne) return null;
    return { southWest: sw, northEast: ne };
  }

  const startupBoundsPlain = normalizePlainBoundsForStartup(session.bounds);
  if (startupBoundsPlain) {
    session.bounds = {
      _southWest: { ...startupBoundsPlain.southWest },
      _northEast: { ...startupBoundsPlain.northEast },
      southWest: { ...startupBoundsPlain.southWest },
      northEast: { ...startupBoundsPlain.northEast }
    };
  }
 
  const mapLayers = {
    pale: { url: "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png", maxZoom: 18 },
    std: { url: "https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png", maxZoom: 18 },
    photo: { url: "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg", maxZoom: 18 },
    relief: { url: "https://cyberjapandata.gsi.go.jp/xyz/relief/{z}/{x}/{y}.png", maxZoom: 15 },
    hillshade: { url: "https://cyberjapandata.gsi.go.jp/xyz/hillshademap/{z}/{x}/{y}.png", maxZoom: 16 }
  };
 
  const headerDateTime = document.getElementById("headerDateTime");
  let gridOverlay = document.getElementById("gridOverlay");
  const cursorLatDisplay = document.getElementById("cursorLatDisplay");
  const cursorLngDisplay = document.getElementById("cursorLngDisplay");
  const cursorGridDisplay = document.getElementById("cursorGridDisplay");
  const cursorMgrsDisplay = document.getElementById("cursorMgrsDisplay");
 
  const gridSearchInput = document.getElementById("gridSearchInput");
  const gridSearchBtn = document.getElementById("gridSearchBtn");
  const fixedGridSizeSelect = document.getElementById("fixedGridSizeSelect");
  const gridLineColor = document.getElementById("gridLineColor");
  const gridLineOpacity = document.getElementById("gridLineOpacity");
  const gridLineOpacityValue = document.getElementById("gridLineOpacityValue");
  const gridLineWeight = document.getElementById("gridLineWeight");
  const gridLineWeightValue = document.getElementById("gridLineWeightValue");
  const resetGridLineStyle = document.getElementById("resetGridLineStyle");
  const gridLineStatusText = document.getElementById("gridLineStatusText");
  const openGridSettingBtn = document.getElementById("openGridSettingBtn");
  const openMapTypeSettingBtn = document.getElementById("openMapTypeSettingBtn");
  const openCoordinateSettingBtn = document.getElementById("openCoordinateSettingBtn");
  const gridSettingSection = document.getElementById("gridSettingSection");
  const mapTypeSettingSection = document.getElementById("mapTypeSettingSection");
  const coordinateSettingSection = document.getElementById("coordinateSettingSection");
  const fixedMapType = document.getElementById("fixedMapType");
  const reconfigureDisasterAreaBtn = document.getElementById("reconfigureDisasterAreaBtn");
  const mapTypeStatusText = document.getElementById("mapTypeStatusText");
  const coordinateTypeSelect = document.getElementById("coordinateTypeSelect");
  const coordinateTypeStatusText = document.getElementById("coordinateTypeStatusText");
  const coordSearchInput = document.getElementById("coordSearchInput");
  const coordSearchBtn = document.getElementById("coordSearchBtn");
  const coordModeDmsBtn = document.getElementById("coordModeDmsBtn");
  const coordModeDecimalBtn = document.getElementById("coordModeDecimalBtn");
  const coordDmsInputs = document.getElementById("coordDmsInputs");
  const coordDecimalInputs = document.getElementById("coordDecimalInputs");
  const coordLatDmsInput = document.getElementById("coordLatDmsInput");
  const coordLngDmsInput = document.getElementById("coordLngDmsInput");
  const coordLatDecimalInput = document.getElementById("coordLatDecimalInput");
  const coordLngDecimalInput = document.getElementById("coordLngDecimalInput");
  const addressSearchInput = document.getElementById("addressSearchInput");
  const addressSearchBtn = document.getElementById("addressSearchBtn");
  const incidentSearchInput = document.getElementById("incidentSearchInput");
  const incidentSearchBtn = document.getElementById("incidentSearchBtn");
  const shareUrlInput = document.getElementById("shareUrlInput");
  const copyShareUrlBtn = document.getElementById("copyShareUrlBtn");
  const refreshShareQrBtn = document.getElementById("refreshShareQrBtn");
  const startLiveShareBtn = document.getElementById("startLiveShareBtn");
  const updateLiveShareBtn = document.getElementById("updateLiveShareBtn");
  const stopLiveShareBtn = document.getElementById("stopLiveShareBtn");
  const endLiveShareBtn = document.getElementById("endLiveShareBtn");
  const liveShareOutput = document.getElementById("liveShareOutput");
  const liveShareStateBadge = document.getElementById("liveShareStateBadge");
  const liveShareUpdatedAt = document.getElementById("liveShareUpdatedAt");
  const liveAutoSendRow = document.getElementById("liveAutoSendRow");
  const liveAutoSendCheckbox = document.getElementById("liveAutoSendCheckbox");
  const liveShareMetrics = document.getElementById("liveShareMetrics");
  const liveLastSentAt = document.getElementById("liveLastSentAt");
  const liveLastReceivedAt = document.getElementById("liveLastReceivedAt");
  const liveViewerCount = document.getElementById("liveViewerCount");
  const refreshLiveMetricsBtn = document.getElementById("refreshLiveMetricsBtn");
  const liveMetricsCheckedAt = document.getElementById("liveMetricsCheckedAt");
  let liveMetricsRequestInFlight = false;
  const saveShareQrBtn = document.getElementById("saveShareQrBtn");
  const openViewerBtn = document.getElementById("openViewerBtn");
  const shareQrCode = document.getElementById("shareQrCode");
  const shareCopyStatus = document.getElementById("shareCopyStatus");
  const gpxFileInput = document.getElementById("gpxFileInput");
  const trackColor = document.getElementById("trackColor");
  const trackWeight = document.getElementById("trackWeight");
  const trackWeightValue = document.getElementById("trackWeightValue");
  const applyGpxTrackBtn = document.getElementById("applyGpxTrackBtn");
  const clearGpxTrackBtn = document.getElementById("clearGpxTrackBtn");
  const trackStatusText = document.getElementById("trackStatusText");
  const trackItemList = document.getElementById("trackItemList");
  const trackColorPresets = document.querySelectorAll(".trackColorPreset");
 
  const drawType = document.getElementById("drawType");
  const drawColor = document.getElementById("drawColor");
  const colorPresets = document.querySelectorAll(".colorPreset");
  const lineWeight = document.getElementById("lineWeight");
  const lineWeightValue = document.getElementById("lineWeightValue");
  const lineStyle = document.getElementById("lineStyle");
  const lineOpacity = document.getElementById("lineOpacity");
  const lineOpacityValue = document.getElementById("lineOpacityValue");
  const fillMode = document.getElementById("fillMode");
  const clearDrawingsBtn = document.getElementById("clearDrawingsBtn");
  const drawStatusText = document.getElementById("drawStatusText");
  const shapeToolSettings = document.getElementById("shapeToolSettings");
  const shapeManagementSettings = document.getElementById("shapeManagementSettings");
  const textToolSettings = document.getElementById("textToolSettings");
  const textContentInput = document.getElementById("textContentInput");
  const textColorInput = document.getElementById("textColorInput");
  const textBackgroundEnabled = document.getElementById("textBackgroundEnabled");
  const textBackgroundColorInput = document.getElementById("textBackgroundColorInput");
  const textBackgroundOpacityInput = document.getElementById("textBackgroundOpacityInput");
  const textBackgroundOpacityValue = document.getElementById("textBackgroundOpacityValue");
  const textFontFamilyInput = document.getElementById("textFontFamilyInput");
  const textFontSizeInput = document.getElementById("textFontSizeInput");
  const textFontSizeValue = document.getElementById("textFontSizeValue");
  const textBoldInput = document.getElementById("textBoldInput");
  const textOrientationInput = document.getElementById("textOrientationInput");
  const textBoxWidthInput = document.getElementById("textBoxWidthInput");
  const textBoxWidthValue = document.getElementById("textBoxWidthValue");
  const textBoxHeightInput = document.getElementById("textBoxHeightInput");
  const textBoxHeightValue = document.getElementById("textBoxHeightValue");
  const clearTextsBtn = document.getElementById("clearTextsBtn");
  const textEditPanel = document.getElementById("textEditPanel");
  const textEditContent = document.getElementById("textEditContent");
  const textEditColor = document.getElementById("textEditColor");
  const textEditBackgroundEnabled = document.getElementById("textEditBackgroundEnabled");
  const textEditBackgroundColor = document.getElementById("textEditBackgroundColor");
  const textEditBackgroundOpacity = document.getElementById("textEditBackgroundOpacity");
  const textEditBackgroundOpacityValue = document.getElementById("textEditBackgroundOpacityValue");
  const textEditFontFamily = document.getElementById("textEditFontFamily");
  const textEditFontSize = document.getElementById("textEditFontSize");
  const textEditFontSizeValue = document.getElementById("textEditFontSizeValue");
  const textEditBold = document.getElementById("textEditBold");
  const textEditOrientation = document.getElementById("textEditOrientation");
  const textEditBoxWidth = document.getElementById("textEditBoxWidth");
  const textEditBoxWidthValue = document.getElementById("textEditBoxWidthValue");
  const textEditBoxHeight = document.getElementById("textEditBoxHeight");
  const textEditBoxHeightValue = document.getElementById("textEditBoxHeightValue");
  const saveTextEdit = document.getElementById("saveTextEdit");
  const deleteTextEdit = document.getElementById("deleteTextEdit");
  const closeTextEdit = document.getElementById("closeTextEdit");
 
  const shapeEditPanel = document.getElementById("shapeEditPanel");
  const shapeEditColor = document.getElementById("shapeEditColor");
  const shapeEditWeight = document.getElementById("shapeEditWeight");
  const shapeEditWeightValue = document.getElementById("shapeEditWeightValue");
  const shapeEditStyle = document.getElementById("shapeEditStyle");
  const shapeEditOpacity = document.getElementById("shapeEditOpacity");
  const shapeEditOpacityValue = document.getElementById("shapeEditOpacityValue");
  const shapeEditFillMode = document.getElementById("shapeEditFillMode");
  const startShapeGeometryEdit = document.getElementById("startShapeGeometryEdit");
  const shapeGeometryEditActions = document.getElementById("shapeGeometryEditActions");
  const saveShapeGeometryEdit = document.getElementById("saveShapeGeometryEdit");
  const cancelShapeGeometryEdit = document.getElementById("cancelShapeGeometryEdit");
  const saveShapeEdit = document.getElementById("saveShapeEdit");
  const copyShapeEdit = document.getElementById("copyShapeEdit");
  const duplicateShapeEdit = document.getElementById("duplicateShapeEdit");
  const deleteShapeEdit = document.getElementById("deleteShapeEdit");
  const closeShapeEdit = document.getElementById("closeShapeEdit");

  const measureEditPanel = document.getElementById("measureEditPanel");
  const measureEditName = document.getElementById("measureEditName");
  const startMeasureSubtract = document.getElementById("startMeasureSubtract");
  const clearMeasureSubtract = document.getElementById("clearMeasureSubtract");
  const measureSubtractStatus = document.getElementById("measureSubtractStatus");
  let subtractDrawing = null;
  const measureEditLineColor = document.getElementById("measureEditLineColor");
  const measureEditFillColor = document.getElementById("measureEditFillColor");
  const measureEditOpacity = document.getElementById("measureEditOpacity");
  const measureEditOpacityValue = document.getElementById("measureEditOpacityValue");
  const measureEditWeight = document.getElementById("measureEditWeight");
  const measureEditWeightValue = document.getElementById("measureEditWeightValue");
  const startMeasureVertexEdit = document.getElementById("startMeasureVertexEdit");
  const addMeasureVertexMode = document.getElementById("addMeasureVertexMode");
  const deleteMeasureVertexMode = document.getElementById("deleteMeasureVertexMode");
  const measureVertexEditActions = document.getElementById("measureVertexEditActions");
  const saveMeasureVertexEdit = document.getElementById("saveMeasureVertexEdit");
  const cancelMeasureVertexEdit = document.getElementById("cancelMeasureVertexEdit");
  const saveMeasureEdit = document.getElementById("saveMeasureEdit");
  const deleteMeasureEdit = document.getElementById("deleteMeasureEdit");
  const closeMeasureEdit = document.getElementById("closeMeasureEdit");
 
  const editPanel = document.getElementById("editPanel");
  const pinType = document.getElementById("pinType");
  const pinLatLng = document.getElementById("pinLatLng");
  const pinCoordinateEditBtn = document.getElementById("pinCoordinateEditBtn");

  const gridNo = document.getElementById("gridNo");
  const incidentNo = document.getElementById("incidentNo");
  const pinMgrs10 = document.getElementById("pinMgrs10");
  const pinMgrs10Apply = document.getElementById("pinMgrs10Apply");
  const pinMgrs10Error = document.getElementById("pinMgrs10Error");
  const disasterArea = document.getElementById("disasterArea");
  const summary = document.getElementById("summary");
  const units = document.getElementById("units");
  const selectVehiclesBtn = document.getElementById("selectVehiclesBtn");
  const selectedVehiclesSummary = document.getElementById("selectedVehiclesSummary");
  const vehicleSelectModal = document.getElementById("vehicleSelectModal");
  const vehicleSelectSearch = document.getElementById("vehicleSelectSearch");
  const vehicleSelectList = document.getElementById("vehicleSelectList");
  const vehicleSelectTotal = document.getElementById("vehicleSelectTotal");
  const applyVehicleSelectionBtn = document.getElementById("applyVehicleSelectionBtn");
  const cancelVehicleSelectionBtn = document.getElementById("cancelVehicleSelectionBtn");
  const closeVehicleSelectBtn = document.getElementById("closeVehicleSelectBtn");
  const injuredCount = document.getElementById("injuredCount");
  const attachment = document.getElementById("attachment");
  const attachmentInfo = document.getElementById("attachmentInfo");
  const removeAttachmentBtn = document.getElementById("removeAttachmentBtn");
  const attachmentPreview = document.getElementById("attachmentPreview");
  const savePin = document.getElementById("savePin");
  const closePanel = document.getElementById("closePanel");
 
  const toolPanel = document.getElementById("toolPanel");
  const panelTitle = document.getElementById("panelTitle");
  const closeToolPanel = document.getElementById("closeToolPanel");
  const toolButtons = document.querySelectorAll(".toolBtn");
  const openSaveCenterBtn = document.getElementById("openSaveCenterBtn");
  const panelContents = document.querySelectorAll(".panelContent");
  const activityHistoryList = document.getElementById("activityHistoryList");
 
  const pinContextMenu = document.getElementById("pinContextMenu");
  const completePinBtn = document.getElementById("completePinBtn");
  const deletePinBtn = document.getElementById("deletePinBtn");
  const cancelPinMenuBtn = document.getElementById("cancelPinMenuBtn");
 
  const historyContextMenu = document.getElementById("historyContextMenu");
  const editHistoryBtn = document.getElementById("editHistoryBtn");
  const cancelHistoryCaseBtn = document.getElementById("cancelHistoryCaseBtn");
  const closeHistoryMenuBtn = document.getElementById("closeHistoryMenuBtn");
 
  const historyEditPanel = document.getElementById("historyEditPanel");
  const historyEditType = document.getElementById("historyEditType");
  const historyEditAwareness = document.getElementById("historyEditAwareness");
  const historyEditCompleted = document.getElementById("historyEditCompleted");
  const historyEditGridNo = document.getElementById("historyEditGridNo");
  const historyEditIncidentNo = document.getElementById("historyEditIncidentNo");
  const historyEditDisasterArea = document.getElementById("historyEditDisasterArea");
  const historyEditSummary = document.getElementById("historyEditSummary");
  const historyEditUnits = document.getElementById("historyEditUnits");
  const historyEditInjured = document.getElementById("historyEditInjured");
  const saveHistoryEdit = document.getElementById("saveHistoryEdit");
  const closeHistoryEdit = document.getElementById("closeHistoryEdit");
   const measureModeBtn = document.getElementById("measureModeBtn");
  const measureModeEndBtn = document.getElementById("measureModeEndBtn");
  const measureDrawType = document.getElementById("measureDrawType");
  const measureLineColor = document.getElementById("measureLineColor");
  const measureFillColor = document.getElementById("measureFillColor");
  const measureLinePresets = document.querySelectorAll(".measureLinePreset");
  const measureFillPresets = document.querySelectorAll(".measureFillPreset");
  const measureOpacity = document.getElementById("measureOpacity");
  const measureOpacityValue = document.getElementById("measureOpacityValue");
  const measureWeight = document.getElementById("measureWeight");
  const measureWeightValue = document.getElementById("measureWeightValue");
  const measureStatusText = document.getElementById("measureStatusText");
  const clearLastMeasureBtn = document.getElementById("clearLastMeasureBtn");
  const clearAllMeasureBtn = document.getElementById("clearAllMeasureBtn");
  const measureList = document.getElementById("measureList");
  const measureTotalAreaM2 = document.getElementById("measureTotalAreaM2");
  const measureTotalAreaHa = document.getElementById("measureTotalAreaHa");
  const measureTotalGridCount = document.getElementById("measureTotalGridCount");
  const measureGridAreaM2 = document.getElementById("measureGridAreaM2");
  const measureGridAreaHa = document.getElementById("measureGridAreaHa");
  const measureGridSpan = document.getElementById("measureGridSpan");
  const measureShapeCount = document.getElementById("measureShapeCount");
  const measureIndividualCards = document.getElementById("measureIndividualCards");
  const measureSummaryBanner = document.getElementById("measureSummaryBanner");
  const measureSummaryCloseBtn = document.getElementById("measureSummaryCloseBtn");
 
 
 
  const drawSettings = {
    type: "none",
    color: "#e60000",
    weight: 4,
    style: "solid",
    opacity: 1,
    fillMode: "none"
  };
 
  const measureSettings = {
    active: false,
    type: "none",
    lineColor: "#7e22ce",
    fillColor: "#a855f7",
    opacity: 0.35,
    weight: 3
  };
 
  // 画面表示専用の2点間距離。既存の面積計測・保存データから完全に独立。
  const distanceMeasureLayer = L.layerGroup(); // map生成後に追加
  const distanceMeasurements = [];
  let distanceStart = null;
  let distancePreviewMarker = null;
  let distancePreviewLine = null;
  let distancePreviewLabel = null;
  function distanceLabel(m) { return m < 1000 ? `${m.toFixed(1)} m` : `${(m / 1000).toFixed(2)} km`; }
  function refreshDistanceResults() {
    const target = document.getElementById("distanceMeasureResults");
    if (!target) return;
    target.hidden = !distanceMeasurements.length;
    target.textContent = distanceMeasurements.map((x, i) => `直線距離 ${i + 1}：${distanceLabel(x.meters)}`).join(" ／ ");
  }
  function resetDistanceStart() {
    distanceStart = null;
    if (distancePreviewMarker) { distanceMeasureLayer.removeLayer(distancePreviewMarker); distancePreviewMarker = null; }
    if (distancePreviewLine) { distanceMeasureLayer.removeLayer(distancePreviewLine); distancePreviewLine = null; }
    if (distancePreviewLabel) { distanceMeasureLayer.removeLayer(distancePreviewLabel); distancePreviewLabel = null; }
  }
  function updateDistancePreview(latlng) {
    if (!distanceStart || !measureSettings.active || measureSettings.type !== "distance") return;
    const meters = distanceStart.distanceTo(latlng);
    const midpoint = L.latLng((distanceStart.lat + latlng.lat) / 2, (distanceStart.lng + latlng.lng) / 2);
    if (!distancePreviewLine) {
      distancePreviewLine = L.polyline([distanceStart, latlng], {color:measureSettings.lineColor, weight:measureSettings.weight, opacity:1 - measureSettings.opacity, interactive:false}).addTo(distanceMeasureLayer);
      distancePreviewLabel = L.marker(midpoint, {interactive:false, icon:L.divIcon({className:"distanceMeasureLabel", html:`<span>${distanceLabel(meters)}</span>`})}).addTo(distanceMeasureLayer);
    } else {
      distancePreviewLine.setLatLngs([distanceStart, latlng]);
      distancePreviewLabel.setLatLng(midpoint);
      distancePreviewLabel.setIcon(L.divIcon({className:"distanceMeasureLabel", html:`<span>${distanceLabel(meters)}</span>`}));
    }
    if (measureStatusText) measureStatusText.textContent = `直線距離（計測中）：${distanceLabel(meters)}（終点をクリックして確定）`;
  }
  function handleDistanceClick(latlng) {
    if (!distanceStart) {
      distanceStart = latlng;
      distancePreviewMarker = L.circleMarker(latlng, {radius:5, color:measureSettings.lineColor, weight:2, fillOpacity:1, interactive:false}).addTo(distanceMeasureLayer);
      if (measureStatusText) measureStatusText.textContent = "始点を指定しました。終点をクリックしてください。";
      return;
    }
    const meters = distanceStart.distanceTo(latlng);
    const line = L.polyline([distanceStart, latlng], {color:measureSettings.lineColor, weight:measureSettings.weight, opacity:1 - measureSettings.opacity, interactive:true, bubblingMouseEvents:false}).addTo(distanceMeasureLayer);
    const label = L.marker(L.latLng((distanceStart.lat + latlng.lat)/2, (distanceStart.lng + latlng.lng)/2), {interactive:false, icon:L.divIcon({className:"distanceMeasureLabel", html:`<span>${distanceLabel(meters)}</span>`})}).addTo(distanceMeasureLayer);
    // 距離線のみ右クリック削除。既存の図形・面積計測にはイベントを伝播させない。
    line.options.interactive = true;
    line.options.bubblingMouseEvents = false;
    line.on("contextmenu", (event) => {
      if (event.originalEvent) {
        event.originalEvent.preventDefault();
        event.originalEvent.stopPropagation();
      }
      if (!window.confirm("この直線距離の計測線を削除しますか？")) return;
      const index = distanceMeasurements.findIndex(item => item.line === line);
      if (index < 0) return;
      const [item] = distanceMeasurements.splice(index, 1);
      distanceMeasureLayer.removeLayer(item.line);
      distanceMeasureLayer.removeLayer(item.label);
      refreshDistanceResults();
      updateMeasureStatus();
    });
    distanceMeasurements.push({meters, line, label});
    resetDistanceStart();
    refreshDistanceResults();
    if (measureStatusText) measureStatusText.textContent = `直線距離：${distanceLabel(meters)}（次の始点を指定できます）`;
  }
  function clearLastDistance() {
    if (distanceStart) { resetDistanceStart(); updateMeasureStatus(); return; }
    const item = distanceMeasurements.pop();
    if (item) { distanceMeasureLayer.removeLayer(item.line); distanceMeasureLayer.removeLayer(item.label); }
    refreshDistanceResults(); updateMeasureStatus();
  }
  function clearAllDistances() {
    resetDistanceStart(); distanceMeasurements.length = 0; distanceMeasureLayer.clearLayers(); refreshDistanceResults(); updateMeasureStatus();
  }

  const defaultGridLineSettings = {
    color: "#888888",
    opacity: 0.5,
    weight: 1
  };
 
  let gridLineSettings = loadGridLineSettings();
 
  let fixedBounds = null;
  let displayBounds = null;
 
  let lineStartPoint = null;
  let linePreview = null;
  let polylinePoints = [];
  let polylinePreview = null;
  let polylineClickTimer = null;
  let shapeStartPoint = null;
  let shapePreview = null;
  let freehandDrawing = false;
  let freehandPoints = [];
  let freehandLine = null;
 
  let measurePolylinePoints = [];
  let measurePolylinePreview = null;
  let measurePolylineClickTimer = null;
  let measureFreehandDrawing = false;
  let measureFreehandPoints = [];
  let measureFreehandLine = null;
  let measurements = [];
  let measureSerial = 1;
  let measureSummaryManuallyHidden = false;
 
  let pins = [];
  let selectedPin = null;
  let contextTargetPin = null;
  let selectedHistoryItem = null;
  let editingHistoryItem = null;
  let pendingAttachment = null;
  let activityHistory = [];
  const historyStatusExpanded = { unassigned: false, active: false, completed: false };
  let lastCursorLatLng = null;
  const coordinateTypeLabels = {
    dms: "緯度・経度（60進法）",
    decimal: "緯度・経度（10進法）"
  };
  let coordinateType = loadCoordinateType();
 
  let drawings = [];
  let gridFillSelecting = false;
  let gridFillSelected = new Map();
  let gridFillFirst = null;
  let gridFillCorners = [];
  let gridFillPreview = null;
  let gridFillUndoData = null;
  let gridFillUndoSources = null;

  function gridFillCellAt(latlng) {
    const info = getGridInfo();
    if (!info || !getGridNumber(latlng)) return null;
    const cols = Math.round((info.eastLine-info.westLine)/info.lngStep);
    const rows = Math.round((info.northLine-info.southLine)/info.latStep);
    const col = Math.min(cols-1,Math.max(0,Math.floor((latlng.lng-info.westLine)/info.lngStep)));
    const row = Math.min(rows-1,Math.max(0,Math.floor((info.northLine-latlng.lat)/info.latStep)));
    return makeGridFillCell(row,col,info);
  }

  function makeGridFillCell(row,col,info=getGridInfo(),gridSize=Number(session.gridSize)) {
    const north=info.northLine-row*info.latStep,west=info.westLine+col*info.lngStep;
    return {row,col,label:getColumnName(col)+"-"+(row+1),
      key:[gridSize,info.northLine.toFixed(10),info.westLine.toFixed(10),row,col].join(":"),
      bounds:[[north-info.latStep,west],[north,west+info.lngStep]]};
  }

  function refreshGridFillSelection() {
    if (gridFillPreview) gridFillPreview.clearLayers();
    for (const cell of gridFillSelected.values()) L.rectangle(cell.bounds,{color:"#0066ff",weight:2,fillOpacity:0.12,interactive:false}).addTo(gridFillPreview);
    const mode=document.getElementById("gridFillSelection").value;
    const action="着色";
    const instruction=mode==="corners" ? `四隅を選択 ${gridFillCorners.length}/4点` : mode==="range" ? (gridFillFirst ? "対角の2点目を選択" : "対角の1点目を選択") : "マスをクリック";
    const message=`${action}：${instruction}`;
    document.getElementById("gridFillStatus").textContent=message;
  }

  function gridFillHull(cells) {
    const points=[...cells].sort((a,b)=>a.col-b.col || a.row-b.row);
    const cross=(a,b,c)=>(b.col-a.col)*(c.row-a.row)-(b.row-a.row)*(c.col-a.col);
    const lower=[],upper=[];
    for(const p of points){while(lower.length>1 && cross(lower.at(-2),lower.at(-1),p)<=0)lower.pop();lower.push(p);}
    for(const p of [...points].reverse()){while(upper.length>1 && cross(upper.at(-2),upper.at(-1),p)<=0)upper.pop();upper.push(p);}
    return lower.slice(0,-1).concat(upper.slice(0,-1));
  }

  function gridFillInside(row,col,hull) {
    return hull.every((a,i)=>{const b=hull[(i+1)%hull.length];return (b.col-a.col)*(row-a.row)-(b.row-a.row)*(col-a.col)>=-1e-9;});
  }

  function selectGridFillCell(latlng) {
    if (!gridFillSelecting) return;
    const cell=gridFillCellAt(latlng);
    if (!cell) return;
    const mode=document.getElementById("gridFillSelection").value;
    if (mode==="range") {
      if (!gridFillFirst) {gridFillSelected.clear();gridFillFirst=cell;gridFillSelected.set(cell.key,cell);refreshGridFillSelection();return;}
      const a=gridFillFirst,count=(Math.abs(a.row-cell.row)+1)*(Math.abs(a.col-cell.col)+1);
      if(count>500){alert("1回の反映は500マス以内にしてください。");return;}
      gridFillSelected.clear();
      for(let row=Math.min(a.row,cell.row);row<=Math.max(a.row,cell.row);row++)
        for(let col=Math.min(a.col,cell.col);col<=Math.max(a.col,cell.col);col++){
          const item=makeGridFillCell(row,col);gridFillSelected.set(item.key,item);
        }
      gridFillFirst=null;
    } else if(mode==="corners") {
      if(gridFillCorners.some(p=>p.key===cell.key))return;
      gridFillCorners.push(cell);gridFillSelected.set(cell.key,cell);
      if(gridFillCorners.length<4){refreshGridFillSelection();return;}
      const hull=gridFillHull(gridFillCorners);
      if(hull.length!==4){alert("四隅になる異なる4マスを選んでください。選択をやり直します。");gridFillCorners=[];gridFillSelected.clear();refreshGridFillSelection();return;}
      const r0=Math.min(...hull.map(p=>p.row)),r1=Math.max(...hull.map(p=>p.row));
      const c0=Math.min(...hull.map(p=>p.col)),c1=Math.max(...hull.map(p=>p.col));
      if((r1-r0+1)*(c1-c0+1)>10000){alert("選択範囲が広すぎます。小さい範囲に分けてください。");gridFillCorners=[];gridFillSelected.clear();refreshGridFillSelection();return;}
      gridFillSelected.clear();
      for(let row=r0;row<=r1;row++)for(let col=c0;col<=c1;col++)if(gridFillInside(row,col,hull)){
        const item=makeGridFillCell(row,col);gridFillSelected.set(item.key,item);
        if(gridFillSelected.size>500){alert("1回の反映は500マス以内にしてください。");gridFillCorners=[];gridFillSelected.clear();refreshGridFillSelection();return;}
      }
      gridFillCorners=[];
    } else if(mode==="single") {gridFillSelected.clear();gridFillSelected.set(cell.key,cell);}
    else return;
    applyGridFillSelection(false);
  }

  function beginGridFillSelection() {
    endGridFillSelection(false);
    const method=document.getElementById("gridFillSelection");
    if(!method.value)return;
    if(!getGridInfo()){alert("グリッド幅を設定してください。");method.value="";return;}
    if(measureSettings.active || subtractDrawing || drawSettings.type!=="none"){alert("計測・図形の作図を終了してから選択してください。");method.value="";return;}
    gridFillSelecting=true;refreshGridFillSelection();
  }

  function endGridFillSelection(resetMethod=true) {
    gridFillSelecting=false;gridFillFirst=null;gridFillCorners=[];gridFillSelected.clear();
    if(resetMethod){const method=document.getElementById("gridFillSelection");if(method)method.value="";}
    if(gridFillPreview)gridFillPreview.clearLayers();
    const status=document.getElementById("gridFillStatus");if(status)status.textContent="選択を終了しました。";
  }

  function removeGridFillItems(predicate) {
    drawings=drawings.filter(item=>{
      if(!item.meta?.gridFill || !predicate(item.meta.gridFill))return true;
      drawingLayer.removeLayer(item.layer);return false;
    });
    applyDrawingLayerFilter();
  }

  // Original geographic footprints survive grid-size changes and .glink saves.
  // They are kept in session, not copied into each live-share cell.
  function gridFillSourceBounds(points) {
    const coords=[];
    function visit(p){
      if(Array.isArray(p)){if(p.length===2 && p.every(Number.isFinite))coords.push({lat:p[0],lng:p[1]});else p.forEach(visit);}
      else if(p && Number.isFinite(p.lat) && Number.isFinite(p.lng))coords.push(p);
    }
    visit(points);if(!coords.length)return null;
    return [Math.min(...coords.map(p=>p.lat)),Math.min(...coords.map(p=>p.lng)),Math.max(...coords.map(p=>p.lat)),Math.max(...coords.map(p=>p.lng))];
  }

  function getGridFillSources() {
    if(!Array.isArray(session.gridFillSources)) {
      session.gridFillSources=drawings.filter(item=>item.meta?.gridFill).map(item=>{
        const data=getShapeData(item.layer),bounds=gridFillSourceBounds(data?.latlngs);
        return bounds ? {bounds,color:item.meta.color,opacity:Number(item.meta.fillOpacity??0.3),name:item.meta.gridFill.name||"マス着色"} : null;
      }).filter(Boolean);
    }
    return session.gridFillSources;
  }

  function subtractGridFillRect(source,cut) {
    const [s,w,n,e]=source.bounds,[cs,cw,cn,ce]=cut;
    const a=Math.max(s,cs),b=Math.max(w,cw),c=Math.min(n,cn),d=Math.min(e,ce);
    if(c-a<=1e-12 || d-b<=1e-12)return [source];
    return [[s,w,a,e],[c,w,n,e],[a,w,c,b],[a,d,c,e]]
      .filter(p=>p[2]-p[0]>1e-12 && p[3]-p[1]>1e-12).map(bounds=>({...source,bounds}));
  }

  function updateGridFillSources(cells,erase) {
    let sources=getGridFillSources().map(s=>({...s,bounds:[...s.bounds]}));
    for(const cell of cells) {
      const cut=[cell.bounds[0][0],cell.bounds[0][1],cell.bounds[1][0],cell.bounds[1][1]];
      sources=sources.flatMap(source=>subtractGridFillRect(source,cut));
      if(!erase)sources.push({bounds:cut,color:document.getElementById("gridFillColor").value,
        opacity:Number(document.getElementById("gridFillOpacity").value)/100,name:"マス着色"});
      if(sources.length>8000)throw new Error("元の着色範囲が細かくなりすぎています。これ以上の編集は範囲を整理してから行ってください。");
    }
    return sources;
  }

  function projectGridFillSources(sources,gridSize) {
    const info=getGridInfo(gridSize);if(!info)return [];
    const cols=Math.round((info.eastLine-info.westLine)/info.lngStep),rows=Math.round((info.northLine-info.southLine)/info.latStep);
    const cells=new Map();
    sources.forEach((source,order)=>{
      const b=source.bounds;
      if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)||b[2]<=b[0]||b[3]<=b[1])return;
      const [s,w,n,e]=b;
      const c0=Math.max(0,Math.floor((w-info.westLine)/info.lngStep+1e-8));
      const c1=Math.min(cols-1,Math.ceil((e-info.westLine)/info.lngStep-1e-8)-1);
      const r0=Math.max(0,Math.floor((info.northLine-n)/info.latStep+1e-8));
      const r1=Math.min(rows-1,Math.ceil((info.northLine-s)/info.latStep-1e-8)-1);
      if((c1-c0+1)*(r1-r0+1)>10000)throw new Error("引継ぎ範囲が広すぎます。より大きいグリッド幅を選んでください。");
      for(let row=r0;row<=r1;row++)for(let col=c0;col<=c1;col++){
        const cell=makeGridFillCell(row,col,info,gridSize),[[ss,ww],[nn,ee]]=cell.bounds;
        const height=Math.min(n,nn)-Math.max(s,ss),width=Math.min(e,ee)-Math.max(w,ww);
        if(height<=1e-12 || width<=1e-12)continue; // Touching an edge or corner is not overlap.
        let target=cells.get(cell.key);if(!target){target={cell,colors:new Map()};cells.set(cell.key,target);}
        const group=target.colors.get(source.color)||{area:0,order:-1,source};
        group.area+=height*width;if(order>=group.order){group.order=order;group.source=source;}target.colors.set(source.color,group);
        if(cells.size>2000)throw new Error("引継ぎ後の着色が2000マスを超えます。より大きいグリッド幅を選んでください。");
      }
    });
    return [...cells.values()].map(({cell,colors})=>{
      let best=null;for(const group of colors.values()){
        const tolerance=Math.max(group.area,best?.area||0)*1e-8;
        if(!best||group.area>best.area+tolerance||(Math.abs(group.area-best.area)<=tolerance&&group.order>best.order))best=group;
      }
      return {cell,source:best.source};
    });
  }

  function renderProjectedGridFill(projected) {
    removeGridFillItems(()=>true);
    for(const {cell,source} of projected) {
      const meta={id:crypto.randomUUID(),type:"rectangle",color:source.color,weight:1,style:"solid",opacity:0.4,fillMode:"semi",fillOpacity:source.opacity,
        gridFill:{key:cell.key,label:cell.label,name:source.name||"マス着色",size:Number(session.gridSize)}};
      finishDrawingLayer(L.rectangle(cell.bounds,{interactive:false}),meta);
    }
    renderGridFillLegend();
  }

  function applyGridFillSelection(erase=false) {
    if(!gridFillSelected.size || gridFillFirst){alert("着色するマスの選択を完了してください。");return;}
    const remaining=drawings.filter(item=>item.meta?.gridFill && !gridFillSelected.has(item.meta.gridFill.key)).length;
    if(!erase && remaining+gridFillSelected.size>2000){alert("着色は全体で2000マス以内にしてください。");return;}
    let nextSources;
    try { nextSources=updateGridFillSources([...gridFillSelected.values()],erase); }
    catch(error){alert(error.message);return;}
    gridFillUndoSources=JSON.parse(JSON.stringify(getGridFillSources()));
    gridFillUndoData=drawings.filter(item=>item.meta?.gridFill).map(item=>getShapeData(item.layer));
    session.gridFillSources=nextSources;
    removeGridFillItems(fill=>gridFillSelected.has(fill.key));
    if(!erase){
      const color=document.getElementById("gridFillColor").value;
      const opacity=Number(document.getElementById("gridFillOpacity").value)/100;
      const name="マス着色";
      for(const cell of gridFillSelected.values()){
        const meta={id:crypto.randomUUID(),type:"rectangle",color,weight:1,style:"solid",opacity:0.4,fillMode:"semi",fillOpacity:opacity,
          gridFill:{key:cell.key,label:cell.label,name,size:Number(session.gridSize)}};
        finishDrawingLayer(L.rectangle(cell.bounds,{interactive:false}),meta);
      }
    }
    const applied=gridFillSelected.size;gridFillFirst=null;gridFillCorners=[];gridFillSelected.clear();
    if(gridFillPreview)gridFillPreview.clearLayers();
    renderGridFillLegend();refreshGridFillSelection();
    document.getElementById("gridFillStatus").textContent=`${applied}マスを${erase?"解除":"着色"}しました。続けて選択できます。`;
  }

  function renderGridFillLegend() {
    const target=document.getElementById("gridFillLegend");if(!target)return;
    target.replaceChildren();const groups=new Map();
    for(const item of drawings){const fill=item.meta?.gridFill;if(!fill)continue;
      const key=JSON.stringify([fill.name,item.meta.color]);const group=groups.get(key)||{name:fill.name,color:item.meta.color,count:0};group.count++;groups.set(key,group);}
    for(const group of groups.values()){
      const row=document.createElement("p"),swatch=document.createElement("span");
      swatch.style.cssText="display:inline-block;width:14px;height:14px;margin-right:6px;border:1px solid #64748b";
      swatch.style.backgroundColor=group.color;row.append(swatch,document.createTextNode(`${group.name}：${group.count}マス`));target.append(row);
    }
  }

  function setupGridFillControls() {
    gridFillPreview=L.layerGroup().addTo(map);
    document.getElementById("openGridFillBtn").addEventListener("click",()=>{setSettingSection("fill");renderGridFillLegend();});
    document.getElementById("gridFillEnd").addEventListener("click",()=>endGridFillSelection());
    document.getElementById("gridFillUndo").addEventListener("click",()=>{
      if(!gridFillUndoData)return;endGridFillSelection();const restore=gridFillUndoData;gridFillUndoData=null;
      if(gridFillUndoSources)session.gridFillSources=gridFillUndoSources;gridFillUndoSources=null;
      removeGridFillItems(()=>true);restore.forEach(item=>createShapeFromData(item));renderGridFillLegend();
    });
    document.getElementById("gridFillSelection").addEventListener("change",beginGridFillSelection);
    document.getElementById("gridFillOpacity").addEventListener("input",event=>document.getElementById("gridFillOpacityText").textContent=event.target.value);
    document.getElementById("gridFillVisible").addEventListener("change",event=>{layerVisibility.gridFill=event.target.checked;applyLayerVisibility();});
    document.addEventListener("keydown",event=>{if(event.key==="Escape")endGridFillSelection();});
  }

  let texts = [];
  let selectedTextItem = null;
  let tracks = [];
  let trackSerial = 1;

  // Version2026.08.03 Build1730: 指揮本部モード簡易レイヤ（第2段階）
  const defaultLayerVisibility = Object.freeze({
    grid: true,
    pins: true,
    pinFire: true,
    pinRescue: true,
    pinEmergency: true,
    pinOther: true,
    pinUnassigned: true,
    pinActive: true,
    pinCompleted: true,
    drawings: true,
    gridFill: true,
    drawingLine: true,
    drawingPolyline: true,
    drawingRectangle: true,
    drawingCircle: true,
    drawingArrow: true,
    drawingFreehand: true,
    measurements: true,
    tracks: true,
    texts: true
  });
  let layerVisibility = {
    ...defaultLayerVisibility,
    ...(session.layerVisibility && typeof session.layerVisibility === "object" ? session.layerVisibility : {})
  };
  let selectedShape = null;
  let shapeGeometryEditState = null;
  let selectedMeasurement = null;
  let measurementVertexEditState = null;
  let copiedShapeData = null;
  let pasteMode = false;
  let dragShapeState = null;
 
  const map = L.map("map", {
    zoomControl: false,
    dragging: true,
    touchZoom: true,
    scrollWheelZoom: true,
    zoomSnap: 0.25,
    zoomDelta: 0.25,
    doubleClickZoom: true,
    boxZoom: true,
    keyboard: true,
    attributionControl: true
  });
 
  // 水利表示専用：既存の部隊登録・保存センターとは独立して参照する。
  window.glinkWaterMapContext = { map, getDisasterBounds: () => fixedBounds };

  // Version2026.08.03 Build1730:
  // グリッド番号をLeaflet内部の専用ペインへ移し、図形より前・ピン情報より後ろに固定する。
  // 兄弟要素だった旧gridOverlayでは、地図内部のTooltipがz-indexを上げても前面に出られなかった。
  const originalGridOverlay = gridOverlay;
  const gridLabelPane = map.createPane("gridLabelPane");
  gridLabelPane.id = "gridOverlay";
  gridLabelPane.style.zIndex = "700";
  gridLabelPane.style.pointerEvents = "none";
  if (originalGridOverlay && originalGridOverlay !== gridLabelPane) {
    originalGridOverlay.remove();
  }
  gridOverlay = gridLabelPane;

  // ピン情報Tooltip専用ペイン。グリッド番号より前面に固定する。
  const pinInfoPane = map.createPane("pinInfoPane");
  pinInfoPane.style.zIndex = "6000";
  pinInfoPane.style.pointerEvents = "none";

  const selectedMapType = session.mapType || "pale";
  const selectedLayer = mapLayers[selectedMapType] || mapLayers.pale;
 
  let baseTileLayer = L.tileLayer(selectedLayer.url, {
    maxZoom: selectedLayer.maxZoom,

    // 淡色地図を通常の濃度で表示する。
    opacity: 1,

    minZoom: 2,
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>',
    crossOrigin: true
  }).addTo(map);
 
  const gridLayer = L.layerGroup().addTo(map);
  const trackLayer = L.layerGroup().addTo(map);
  const drawingLayer = L.layerGroup().addTo(map);
  const textLayer = L.layerGroup().addTo(map);
  const measureLayer = L.layerGroup().addTo(map);
  distanceMeasureLayer.addTo(map);
  const pinLayer = L.layerGroup().addTo(map);
  const searchHighlightLayer = L.layerGroup().addTo(map);
  const coordSearchLayer = L.layerGroup().addTo(map);
  const incidentSearchLayer = L.layerGroup().addTo(map);

  const layerControls = {
    grid: document.getElementById("layerGridVisible"),
    pins: document.getElementById("layerPinsVisible"),
    pinFire: document.getElementById("layerPinFireVisible"),
    pinRescue: document.getElementById("layerPinRescueVisible"),
    pinEmergency: document.getElementById("layerPinEmergencyVisible"),
    pinOther: document.getElementById("layerPinOtherVisible"),
    pinUnassigned: document.getElementById("layerPinUnassignedVisible"),
    pinActive: document.getElementById("layerPinActiveVisible"),
    pinCompleted: document.getElementById("layerPinCompletedVisible"),
    drawings: document.getElementById("layerDrawingsVisible"),
    gridFill: document.getElementById("layerGridFillVisible"),
    drawingLine: document.getElementById("layerDrawingLineVisible"),
    drawingPolyline: document.getElementById("layerDrawingPolylineVisible"),
    drawingRectangle: document.getElementById("layerDrawingRectangleVisible"),
    drawingCircle: document.getElementById("layerDrawingCircleVisible"),
    drawingArrow: document.getElementById("layerDrawingArrowVisible"),
    drawingFreehand: document.getElementById("layerDrawingFreehandVisible"),
    measurements: document.getElementById("layerMeasurementsVisible"),
    tracks: document.getElementById("layerTracksVisible"),
    texts: document.getElementById("layerTextsVisible")
  };
  const showAllLayersBtn = document.getElementById("showAllLayersBtn");
  const layerTextsCount = document.getElementById("layerTextsCount");
  const layerPinsAccordionBtn = document.getElementById("layerPinsAccordionBtn");
  const layerPinsDetails = document.getElementById("layerPinsDetails");
  const layerDrawingsAccordionBtn = document.getElementById("layerDrawingsAccordionBtn");
  const layerDrawingsDetails = document.getElementById("layerDrawingsDetails");
  const layerMeasurementsAccordionBtn = document.getElementById("layerMeasurementsAccordionBtn");
  const layerMeasurementsDetails = document.getElementById("layerMeasurementsDetails");
  const layerMeasurementItemList = document.getElementById("layerMeasurementItemList");
  const layerMeasurementsCount = document.getElementById("layerMeasurementsCount");
  const layerTracksAccordionBtn = document.getElementById("layerTracksAccordionBtn");
  const layerTracksDetails = document.getElementById("layerTracksDetails");
  const layerTrackItemList = document.getElementById("layerTrackItemList");
  const layerDrawingsCount = document.getElementById("layerDrawingsCount");
  const layerTracksCount = document.getElementById("layerTracksCount");
  const layerDrawingCountElements = {
    line: document.getElementById("layerDrawingLineCount"), polyline: document.getElementById("layerDrawingPolylineCount"),
    rectangle: document.getElementById("layerDrawingRectangleCount"), circle: document.getElementById("layerDrawingCircleCount"),
    arrow: document.getElementById("layerDrawingArrowCount"), freehand: document.getElementById("layerDrawingFreehandCount")
  };
  const layerPinCountElements = {
    all: document.getElementById("layerPinsCount"),
    fire: document.getElementById("layerPinFireCount"),
    rescue: document.getElementById("layerPinRescueCount"),
    emergency: document.getElementById("layerPinEmergencyCount"),
    other: document.getElementById("layerPinOtherCount"),
    unassigned: document.getElementById("layerPinUnassignedCount"),
    active: document.getElementById("layerPinActiveCount"),
    completed: document.getElementById("layerPinCompletedCount")
  };

  function normalizeLayerVisibility(value) {
    const source = value && typeof value === "object" ? value : {};
    return Object.keys(defaultLayerVisibility).reduce((result, key) => {
      result[key] = source[key] !== false;
      return result;
    }, {});
  }

  function setLayerGroupVisible(group, visible) {
    if (!group) return;
    if (visible) {
      if (!map.hasLayer(group)) map.addLayer(group);
    } else if (map.hasLayer(group)) {
      map.removeLayer(group);
    }
  }

  function isPinVisibleByLayer(data) {
    if (!data || layerVisibility.pins === false) return false;
    const type = normalizePinType(data.type);
    const typeVisible = {
      fire: layerVisibility.pinFire !== false,
      rescue: layerVisibility.pinRescue !== false,
      emergency: layerVisibility.pinEmergency !== false,
      other: layerVisibility.pinOther !== false
    }[type];
    const status = getPinActivityStatus(data);
    const statusVisible = {
      unassigned: layerVisibility.pinUnassigned !== false,
      active: layerVisibility.pinActive !== false,
      completed: layerVisibility.pinCompleted !== false
    }[status];
    return typeVisible && statusVisible;
  }

  function updatePinLayerCounts() {
    const counts = { all: 0, fire: 0, rescue: 0, emergency: 0, other: 0, unassigned: 0, active: 0, completed: 0 };
    pins.forEach(pin => {
      if (!pin || !pin.data) return;
      counts.all += 1;
      counts[normalizePinType(pin.data.type)] += 1;
      counts[getPinActivityStatus(pin.data)] += 1;
    });
    Object.entries(layerPinCountElements).forEach(([key, element]) => {
      if (element) element.textContent = String(counts[key] || 0);
    });
  }

  function applyPinLayerFilter() {
    pins.forEach(pin => {
      if (!pin) return;
      if (isPinVisibleByLayer(pin.data)) {
        if (!pinLayer.hasLayer(pin)) pinLayer.addLayer(pin);
      } else if (pinLayer.hasLayer(pin)) {
        pinLayer.removeLayer(pin);
      }
    });
    updatePinLayerCounts();
  }

  function isDrawingVisibleByLayer(item) {
    if (!item) return false;
    if (item.meta?.gridFill) return layerVisibility.gridFill !== false;
    if (layerVisibility.drawings === false) return false;
    const type = item.meta?.type || item.layer?._fireGridMeta?.type || "polyline";
    const key = { line:"drawingLine", polyline:"drawingPolyline", rectangle:"drawingRectangle", circle:"drawingCircle", arrow:"drawingArrow", freehand:"drawingFreehand" }[type] || "drawingPolyline";
    return layerVisibility[key] !== false;
  }

  function applyDrawingLayerFilter() {
    const counts = { line:0, polyline:0, rectangle:0, circle:0, arrow:0, freehand:0 };
    drawings.forEach(item => {
      if (!item || !item.layer) return;
      const type = item.meta?.type || item.layer?._fireGridMeta?.type || "polyline";
      if (!item.meta?.gridFill && Object.prototype.hasOwnProperty.call(counts, type)) counts[type] += 1;
      if (isDrawingVisibleByLayer(item)) {
        if (!drawingLayer.hasLayer(item.layer)) drawingLayer.addLayer(item.layer);
      } else if (drawingLayer.hasLayer(item.layer)) drawingLayer.removeLayer(item.layer);
    });
    renderGridFillLegend();
    const fillCount=drawings.filter(item=>item.meta?.gridFill).length;
    const fillCountLabel=document.getElementById("layerGridFillCount");
    if(fillCountLabel)fillCountLabel.textContent=String(fillCount);
    if (layerDrawingsCount) layerDrawingsCount.textContent = String(drawings.length-fillCount);
    Object.entries(layerDrawingCountElements).forEach(([key, el]) => { if (el) el.textContent = String(counts[key] || 0); });
  }

  function applyTextLayerFilter() {
    texts.forEach(item => {
      if (!item || !item.marker) return;
      const visible = layerVisibility.texts !== false && item.data?.visible !== false;
      if (visible) { if (!textLayer.hasLayer(item.marker)) textLayer.addLayer(item.marker); }
      else if (textLayer.hasLayer(item.marker)) textLayer.removeLayer(item.marker);
    });
    if (layerTextsCount) layerTextsCount.textContent = String(texts.length);
  }

  function applyMeasurementLayerFilter() {
    measurements.forEach(item => {
      if (!item || !item.layer) return;
      const visible = layerVisibility.measurements !== false && item.visible !== false;
      if (visible) {
        if (!measureLayer.hasLayer(item.layer)) measureLayer.addLayer(item.layer);
        if (item.labelMarker && !measureLayer.hasLayer(item.labelMarker)) measureLayer.addLayer(item.labelMarker);
      } else {
        if (measureLayer.hasLayer(item.layer)) measureLayer.removeLayer(item.layer);
        if (item.labelMarker && measureLayer.hasLayer(item.labelMarker)) measureLayer.removeLayer(item.labelMarker);
      }
    });
    if (layerMeasurementsCount) layerMeasurementsCount.textContent = String(measurements.length);
    renderLayerMeasurementItemList();
  }

  function renderLayerMeasurementItemList() {
    if (!layerMeasurementItemList) return;
    layerMeasurementItemList.innerHTML = "";
    if (!measurements.length) {
      layerMeasurementItemList.innerHTML = '<p class="layerDynamicEmpty">面積図形はありません。</p>';
      return;
    }
    measurements.forEach(item => {
      const label = document.createElement("label");
      label.className = "layerSubToggle layerMeasurementToggle";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = item.visible !== false;
      input.addEventListener("change", () => {
        item.visible = input.checked;
        applyMeasurementLayerFilter();
        persistLayerVisibility();
      });
      const dot = document.createElement("span");
      dot.className = "layerMeasurementColor";
      dot.style.background = item.style?.lineColor || "#7e22ce";
      const name = document.createElement("span");
      name.className = "layerMeasurementName";
      const displayName = getMeasurementDisplayName(item);
      name.textContent = `${item.number} ${displayName}　${formatNumber(item.areaHa, 3)}ha`;
      name.title = `${item.number} ${displayName} / ${formatNumber(item.areaM2)}㎡ / ${formatNumber(item.areaHa, 3)}ha`;
      label.append(input, dot, name);
      layerMeasurementItemList.appendChild(label);
    });
  }

  function applyTrackLayerFilter() {
    tracks.forEach(item => {
      if (!item || !item.layer) return;
      const visible = layerVisibility.tracks !== false && item.visible !== false;
      if (visible) { if (!trackLayer.hasLayer(item.layer)) trackLayer.addLayer(item.layer); }
      else if (trackLayer.hasLayer(item.layer)) trackLayer.removeLayer(item.layer);
    });
    if (layerTracksCount) layerTracksCount.textContent = String(tracks.length);
    renderLayerTrackItemList();
  }

  function setLayerDetailsExpanded(details, button, expanded, label) {
    if (!details || !button) return;
    const open = expanded === true;
    details.hidden = !open; button.textContent = open ? "▲" : "▼";
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", `${label}の詳細を${open ? "閉じる" : "開く"}`);
  }

  function renderLayerTrackItemList() {
    if (!layerTrackItemList) return;
    layerTrackItemList.innerHTML = "";
    if (!tracks.length) { layerTrackItemList.innerHTML = '<p class="layerDynamicEmpty">軌跡はありません。</p>'; return; }
    tracks.forEach(item => {
      const label = document.createElement("label"); label.className = "layerSubToggle layerTrackToggle";
      const input = document.createElement("input"); input.type = "checkbox"; input.checked = item.visible !== false;
      input.addEventListener("change", () => { item.visible = input.checked; applyTrackLayerFilter(); persistLayerVisibility(); });
      const dot = document.createElement("span"); dot.className = "layerTrackColor"; dot.style.background = item.color || "#facc15";
      const name = document.createElement("span"); name.className = "layerTrackName"; name.textContent = item.name || "GPX軌跡"; name.title = name.textContent;
      label.append(input, dot, name); layerTrackItemList.appendChild(label);
    });
  }

  function persistLayerVisibility() {
    session.layerVisibility = { ...layerVisibility };
    try { sessionStorage.setItem("disasterSession", JSON.stringify(session)); localStorage.setItem("disasterSession", JSON.stringify(session)); }
    catch (error) { console.warn("レイヤ表示状態を保存できませんでした。", error); }
  }

  function applyLayerVisibility(options = {}) {
    layerVisibility = normalizeLayerVisibility(layerVisibility);
    const fillToggle=document.getElementById("gridFillVisible");
    if(fillToggle)fillToggle.checked=layerVisibility.gridFill !== false;
    setLayerGroupVisible(gridLayer, layerVisibility.grid);
    if (gridOverlay) gridOverlay.style.display = layerVisibility.grid ? "" : "none";
    applyPinLayerFilter();
    setLayerGroupVisible(pinLayer, layerVisibility.pins);
    applyDrawingLayerFilter();
    setLayerGroupVisible(drawingLayer, layerVisibility.drawings || layerVisibility.gridFill !== false);
    applyTextLayerFilter();
    applyMeasurementLayerFilter();
    setLayerGroupVisible(measureLayer, layerVisibility.measurements);
    applyTrackLayerFilter();
    setLayerGroupVisible(trackLayer, layerVisibility.tracks);

    Object.entries(layerControls).forEach(([key, input]) => {
      if (input) input.checked = layerVisibility[key] !== false;
    });

    if (!options.skipSessionSave) {
      persistLayerVisibility();
    }
  }

  function setPinLayerDetailsExpanded(expanded) {
    if (!layerPinsDetails || !layerPinsAccordionBtn) return;
    const isExpanded = expanded !== false;
    layerPinsDetails.hidden = !isExpanded;
    layerPinsAccordionBtn.textContent = isExpanded ? "▲" : "▼";
    layerPinsAccordionBtn.setAttribute("aria-expanded", String(isExpanded));
    layerPinsAccordionBtn.setAttribute("aria-label", isExpanded
      ? "災害情報の詳細を閉じる"
      : "災害情報の詳細を開く");
  }

  function setupLayerControls() {
    Object.entries(layerControls).forEach(([key, input]) => {
      if (!input) return;
      input.addEventListener("change", () => {
        layerVisibility[key] = !!input.checked;
        applyLayerVisibility();
      });
    });
    if (layerPinsAccordionBtn) {
      layerPinsAccordionBtn.addEventListener("click", () => {
        const expanded = layerPinsAccordionBtn.getAttribute("aria-expanded") === "true";
        setPinLayerDetailsExpanded(!expanded);
      });
    }
    if (layerDrawingsAccordionBtn) layerDrawingsAccordionBtn.addEventListener("click", () => setLayerDetailsExpanded(layerDrawingsDetails, layerDrawingsAccordionBtn, layerDrawingsAccordionBtn.getAttribute("aria-expanded") !== "true", "図形"));
    if (layerMeasurementsAccordionBtn) layerMeasurementsAccordionBtn.addEventListener("click", () => setLayerDetailsExpanded(layerMeasurementsDetails, layerMeasurementsAccordionBtn, layerMeasurementsAccordionBtn.getAttribute("aria-expanded") !== "true", "計測"));
    if (layerTracksAccordionBtn) layerTracksAccordionBtn.addEventListener("click", () => setLayerDetailsExpanded(layerTracksDetails, layerTracksAccordionBtn, layerTracksAccordionBtn.getAttribute("aria-expanded") !== "true", "軌跡"));
    if (showAllLayersBtn) {
      showAllLayersBtn.addEventListener("click", () => {
        layerVisibility = { ...defaultLayerVisibility };
        window.dispatchEvent(new Event("glink-show-all-layers"));
        measurements.forEach(item => { item.visible = true; });
        tracks.forEach(item => { item.visible = true; });
        applyLayerVisibility();
      });
    }
    setPinLayerDetailsExpanded(false);
    setLayerDetailsExpanded(layerDrawingsDetails, layerDrawingsAccordionBtn, false, "図形");
    setLayerDetailsExpanded(layerMeasurementsDetails, layerMeasurementsAccordionBtn, false, "計測");
    setLayerDetailsExpanded(layerTracksDetails, layerTracksAccordionBtn, false, "軌跡");
    applyLayerVisibility({ skipSessionSave: true });
  }

  setupLayerControls();
 
 
  function loadCoordinateType() {
    // Build022.8: 起動時のデフォルトは必ず60進法に戻す。
    // 画面内の設定で10進法へ切替えた場合のみ、その場で反映する。
    const fromSession = session.coordinateType;
    const value = fromSession || "dms";
    return value === "decimal" ? "decimal" : "dms";
  }
 
  function saveCoordinateType() {
    localStorage.setItem("gLinkCoordinateType", coordinateType);
    session.coordinateType = coordinateType;
    try {
      const raw = sessionStorage.getItem("disasterSession");
      if (raw) {
        const stored = JSON.parse(raw);
        stored.coordinateType = coordinateType;
        sessionStorage.setItem("disasterSession", JSON.stringify(stored));
      }
    } catch (error) {
      console.warn("座標種類の保存に失敗しました。", error);
    }
  }
 
  function decimalToDmsParts(value) {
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
 
    return { degrees, minutes, seconds };
  }
 
  function formatDms(value, axis) {
    if (!Number.isFinite(Number(value))) return "-";
    const parts = decimalToDmsParts(value);
    const suffix = axis === "lat" ? (Number(value) >= 0 ? "N" : "S") : (Number(value) >= 0 ? "E" : "W");
    return `${parts.degrees}度${String(parts.minutes).padStart(2, "0")}分${parts.seconds.toFixed(2).padStart(5, "0")}秒${suffix}`;
  }
 
  function formatDecimal(value) {
    if (!Number.isFinite(Number(value))) return "-";
    return Number(value).toFixed(6);
  }
 
  function formatCoordinateValue(value, axis) {
    return coordinateType === "decimal" ? formatDecimal(value) : formatDms(value, axis);
  }
 
  function formatLatLngPair(lat, lng) {
    return `${formatCoordinateValue(lat, "lat")}, ${formatCoordinateValue(lng, "lng")}`;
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
      const lat = parseSingleCoordinate(numbers.slice(0, 3).join("度") + "秒", "lat");
      const lng = parseSingleCoordinate(numbers.slice(3, 6).join("度") + "秒", "lng");
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    }
 
    return null;
  }
 
  let coordinateSearchMode = "dms";

  function formatDmsDigitMask(rawValue, axis) {
    const digits = String(rawValue || "").replace(/\D/g, "");
    const maxLength = axis === "lat" ? 8 : 9;
    const normalized = digits.slice(0, maxLength).padEnd(maxLength, "0");
    const degreeLength = axis === "lat" ? 2 : 3;
    const degrees = normalized.slice(0, degreeLength);
    const minutes = normalized.slice(degreeLength, degreeLength + 2);
    const seconds = normalized.slice(degreeLength + 2, degreeLength + 4);
    const decimals = normalized.slice(degreeLength + 4, degreeLength + 6);
    return `${degrees}度${minutes}分${seconds}.${decimals}秒`;
  }

  function getDmsRawDigits(input, axis) {
    if (!input) return "";
    const maxLength = axis === "lat" ? 8 : 9;
    return String(input.dataset.rawDigits || "").replace(/\D/g, "").slice(0, maxLength);
  }

  function renderDmsMaskedInput(input, axis) {
    if (!input) return;
    input.value = formatDmsDigitMask(getDmsRawDigits(input, axis), axis);
  }

  function setupDmsMaskedInput(input, axis) {
    if (!input) return;
    input.dataset.rawDigits = "";
    renderDmsMaskedInput(input, axis);

    input.addEventListener("keydown", event => {
      if (event.ctrlKey || event.metaKey) return;
      const maxLength = axis === "lat" ? 8 : 9;
      let raw = getDmsRawDigits(input, axis);

      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        if (raw.length < maxLength) raw += event.key;
        input.dataset.rawDigits = raw;
        renderDmsMaskedInput(input, axis);
        return;
      }

      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        input.dataset.rawDigits = raw.slice(0, -1);
        renderDmsMaskedInput(input, axis);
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
      renderDmsMaskedInput(input, axis);
    });

    input.addEventListener("focus", () => {
      requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
    });
  }

  function setCoordinateSearchMode(mode) {
    coordinateSearchMode = mode === "decimal" ? "decimal" : "dms";
    if (coordDmsInputs) coordDmsInputs.hidden = coordinateSearchMode !== "dms";
    if (coordDecimalInputs) coordDecimalInputs.hidden = coordinateSearchMode !== "decimal";
    if (coordModeDmsBtn) coordModeDmsBtn.classList.toggle("active", coordinateSearchMode === "dms");
    if (coordModeDecimalBtn) coordModeDecimalBtn.classList.toggle("active", coordinateSearchMode === "decimal");

    const dmsActionRow = coordLngDmsInput?.closest(".coordInputLine");
    const decimalActionRow = coordLngDecimalInput?.closest(".coordInputLine");
    [dmsActionRow, decimalActionRow].forEach(row => row?.classList.remove("coordInputLineWithAction"));
    const activeActionRow = coordinateSearchMode === "decimal" ? decimalActionRow : dmsActionRow;
    if (activeActionRow && coordSearchBtn) {
      activeActionRow.classList.add("coordInputLineWithAction");
      activeActionRow.appendChild(coordSearchBtn);
    }
  }

  function parseMaskedDmsInput(input, axis) {
    const raw = getDmsRawDigits(input, axis);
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

  function setupCoordinateSearchInputs() {
    setupDmsMaskedInput(coordLatDmsInput, "lat");
    setupDmsMaskedInput(coordLngDmsInput, "lng");
    if (coordModeDmsBtn) coordModeDmsBtn.addEventListener("click", () => setCoordinateSearchMode("dms"));
    if (coordModeDecimalBtn) coordModeDecimalBtn.addEventListener("click", () => setCoordinateSearchMode("decimal"));
    [coordLatDmsInput, coordLngDmsInput, coordLatDecimalInput, coordLngDecimalInput].forEach(input => {
      if (!input) return;
      input.addEventListener("keydown", event => {
        if (event.key === "Enter") searchCoordinate();
      });
    });
    setCoordinateSearchMode("dms");
  }

  function updateCoordinateTypeControls() {
    if (coordinateTypeSelect) coordinateTypeSelect.value = coordinateType;
    if (coordinateTypeStatusText) coordinateTypeStatusText.textContent = coordinateTypeLabels[coordinateType] || coordinateTypeLabels.dms;
  }
 
  function refreshCoordinateDisplays() {
    updateCoordinateTypeControls();
    saveCoordinateType();
    if (lastCursorLatLng) updateCursorInfo(lastCursorLatLng);
    pins.forEach(refreshPin);
    if (selectedPin && selectedPin.data && editPanel && editPanel.style.display !== "none") {
      updatePinLatLngField(selectedPin.data);
    }
    renderActivityHistory();
  }
 
  function setupCoordinateTypeSettingEvents() {
    updateCoordinateTypeControls();
    if (!coordinateTypeSelect) return;
    coordinateTypeSelect.addEventListener("change", () => {
      coordinateType = coordinateTypeSelect.value === "decimal" ? "decimal" : "dms";
      refreshCoordinateDisplays();
    });
  }
 
  function updatePinLatLngField(data) {
    if (!pinLatLng || !data) return;
    // Pin edit field only: omit N/E/S/W suffixes to make the full coordinate visible.
    // Preserve negative values with a minus sign so southern/western coordinates remain editable.
    const pinCoordText = (value, axis) => {
      if (coordinateType === "decimal") return formatDecimal(value);
      const dms = formatDms(value, axis).replace(/[NSEW]$/, "");
      return Number(value) < 0 ? `-${dms}` : dms;
    };
    pinLatLng.value = `${pinCoordText(data.lat, "lat")}, ${pinCoordText(data.lng, "lng")}`;
  }
 
  function refreshPinMgrs10(pin) {
    if (!pinMgrs10 || !pin || !pin.data) return;
    try { pinMgrs10.value = window.GLinkMGRS10.encode(Number(pin.data.lat), Number(pin.data.lng)); }
    catch (_) { pinMgrs10.value = ""; }
    if (pinMgrs10Error) { pinMgrs10Error.textContent = ""; pinMgrs10Error.style.display = "none"; }
  }
  function commitPinMgrs10() {
    if (!selectedPin || !pinMgrs10) return;
    try {
      const pos = window.GLinkMGRS10.decode(pinMgrs10.value);
      // Decode first; never mutate the marker when input is invalid.
      selectedPin.setLatLng([pos.lat, pos.lng]);
      updatePinPositionAfterDrag(selectedPin);
      refreshPinMgrs10(selectedPin);
    } catch (err) {
      if (pinMgrs10Error) { pinMgrs10Error.textContent = err.message || "MGRS番号が不正です。"; pinMgrs10Error.style.display = "block"; }
      pinMgrs10.focus();
    }
  }
  if (pinMgrs10Apply) pinMgrs10Apply.addEventListener("click", commitPinMgrs10);
  if (pinMgrs10) pinMgrs10.addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); commitPinMgrs10(); }
    if (event.key === "Escape") { event.preventDefault(); refreshPinMgrs10(selectedPin); }
  });

  function resetPinCoordinateEdit() {
    if (selectedPin && selectedPin.data) updatePinLatLngField(selectedPin.data);
  }

  // Coordinates remain editable. Only clicking 修正 commits a valid new position.
  if (pinCoordinateEditBtn && pinLatLng) {
    pinCoordinateEditBtn.addEventListener("click", () => {
      if (!selectedPin || !selectedPin.data) return;
      const raw = pinLatLng.value.trim();
      const normalized = normalizeCoordinateInputText(raw);
      const parsed = parseLatLngInput(raw);
      const parts = normalized.split(",").map(v => v.trim());
      const validDms = parts.length === 2 && parts.every((v, i) =>
        /^(?:[+-]?\d+(?:\.\d+)?度\d+(?:\.\d+)?分\d+(?:\.\d+)?秒[NSEW]?)$/i.test(v) &&
        (i === 0 ? !/[EW]/i.test(v) : !/[NS]/i.test(v)));
      const validDecimal = parts.length === 2 && parts.every(v => /^[+-]?\d+(?:\.\d+)?$/.test(v));
      if (!parsed || !(validDms || validDecimal)) {
        window.alert("座標を確認してください。緯度, 経度の順で、10進法または度分秒で入力してください。");
        pinLatLng.focus();
        return;
      }
      selectedPin.setLatLng([parsed.lat, parsed.lng]);
      updatePinPositionAfterDrag(selectedPin);
      updatePinLatLngField(selectedPin.data);
    });
    pinLatLng.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        resetPinCoordinateEdit();
      }
    });
  }

  function getFormattedNowForHeader() {
    const now = new Date();
    const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
    return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日（${weekdays[now.getDay()]}）${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  }

  function startLiveHeaderClock() {
    if (!headerDateTime) return;
    let lastSavedMinute = "";
    const tick = () => {
      const nextValue = getFormattedNowForHeader();
      headerDateTime.value = nextValue;
      headerDateTime.setAttribute("readonly", "readonly");
      const currentMinute = nextValue.replace(/秒.*/, "");
      if (currentMinute !== lastSavedMinute) {
        lastSavedMinute = currentMinute;
        saveSharedHeader({ dateTime: nextValue, coordinateType });
      }
      updateTitleBarHeightForHeader();
      updateFixedHeaderDiagnostic();
    };
    tick();
    window.setInterval(tick, 1000);
  }
 
 
  const HEADER_STORAGE_KEY = "gLink_header";
 
  function loadSharedHeader() {
    const fallback = {
      dateTime: getFormattedNowForHeader(),
      disasterName: "",
      createdUnit: "",
      coordinateType: coordinateType || "dms"
    };
 
    try {
      const raw = sessionStorage.getItem(HEADER_STORAGE_KEY) || localStorage.getItem(HEADER_STORAGE_KEY);
      const fromStorage = raw ? JSON.parse(raw) : {};
      const fromSession = session.header || {};
      return {
        ...fallback,
        ...fromStorage,
        ...fromSession,
        dateTime: fromSession.dateTime || fromStorage.dateTime || fallback.dateTime,
        disasterName: fromSession.disasterName || fromStorage.disasterName || "",
        createdUnit: fromSession.createdUnit || fromStorage.createdUnit || "",
        coordinateType: fromSession.coordinateType || fromStorage.coordinateType || fallback.coordinateType
      };
    } catch (error) {
      console.warn("共通ヘッダー情報を読み込めませんでした。", error);
      return fallback;
    }
  }
 
  function saveSharedHeader(patch = {}) {
    const current = loadSharedHeader();
    const next = {
      ...current,
      ...patch,
      dateTime: patch.dateTime ?? current.dateTime ?? getFormattedNowForHeader(),
      disasterName: patch.disasterName ?? current.disasterName ?? "",
      createdUnit: patch.createdUnit ?? current.createdUnit ?? "",
      coordinateType: patch.coordinateType ?? current.coordinateType ?? coordinateType ?? "dms",
      updatedAt: new Date().toISOString()
    };
 
    session.header = {
      dateTime: next.dateTime,
      disasterName: next.disasterName,
      createdUnit: next.createdUnit,
      coordinateType: next.coordinateType
    };
 
    sessionStorage.setItem(HEADER_STORAGE_KEY, JSON.stringify(next));
    localStorage.setItem(HEADER_STORAGE_KEY, JSON.stringify(next));
 
    try {
      const raw = sessionStorage.getItem("disasterSession");
      if (raw) {
        const stored = JSON.parse(raw);
        stored.header = session.header;
        stored.coordinateType = next.coordinateType;
        sessionStorage.setItem("disasterSession", JSON.stringify(stored));
      }
    } catch (error) {
      console.warn("災害セッションへヘッダー情報を反映できませんでした。", error);
    }
 
    return next;
  }
 
  function getCurrentHeaderFromScreen() {
    return {
      dateTime: headerDateTime ? headerDateTime.value : "",
      disasterName: document.getElementById("disasterName")?.value || "",
      createdUnit: document.getElementById("createdUnit")?.value || "",
      coordinateType
    };
  }
 
  function applySharedHeaderToScreen() {
    const header = loadSharedHeader();
    const disasterNameInput = document.getElementById("disasterName");
    const createdUnitInput = document.getElementById("createdUnit");
 
    if (headerDateTime) headerDateTime.value = header.dateTime || getFormattedNowForHeader();
    if (disasterNameInput) disasterNameInput.value = header.disasterName || "";
    if (createdUnitInput) createdUnitInput.value = header.createdUnit || "";
 
    saveSharedHeader({
      dateTime: headerDateTime ? headerDateTime.value : header.dateTime,
      disasterName: disasterNameInput ? disasterNameInput.value : header.disasterName,
      createdUnit: createdUnitInput ? createdUnitInput.value : header.createdUnit,
      coordinateType
    });
  }
 
  function syncHeaderFromScreen() {
    saveSharedHeader(getCurrentHeaderFromScreen());
  }


  function updateTitleBarHeightForHeader() {
    const titleBar = document.getElementById("titleBar");
    if (!titleBar) return;
    const height = Math.ceil(titleBar.getBoundingClientRect().height || 74);
    document.documentElement.style.setProperty("--fixed-titlebar-height", `${height}px`);
    if (typeof map !== "undefined" && map && typeof map.invalidateSize === "function") {
      window.setTimeout(() => map.invalidateSize(), 0);
    }
  }

  function updateFixedHeaderDiagnostic() {
    const body = document.getElementById("fixedHeaderDiagnosticBody");
    if (!body) return;
    const titleBar = document.getElementById("titleBar");
    const titleMain = document.querySelector(".titleMain");
    const headerFields = document.querySelector(".headerFields");
    const disasterNameInput = document.getElementById("disasterName");
    const createdUnitInput = document.getElementById("createdUnit");
    const currentInfoPanel = document.getElementById("currentInfoPanel");
    const fields = [headerDateTime, disasterNameInput, createdUnitInput].filter(Boolean);
    const line = (name, el) => {
      if (!el) return `${name}：取得不可`;
      return `${name}：表示幅 ${Math.round(el.getBoundingClientRect().width)}px / 内容幅 ${Math.round(el.scrollWidth)}px / 文字数 ${(el.value || el.textContent || "").length}`;
    };
    const titleRect = titleBar ? titleBar.getBoundingClientRect() : null;
    const fieldsStyle = headerFields ? getComputedStyle(headerFields) : null;
    const diagnosticLines = [
      `Build：022.9 ヘッダー全項目被り防止・小画面2段表示`,
      `画面幅：${window.innerWidth}px`,
      `タイトルバー高さ：${titleRect ? Math.round(titleRect.height) : "取得不可"}px`,
      `ヘッダー列：${fieldsStyle ? fieldsStyle.gridTemplateColumns : "取得不可"}`,
      `項目間隔：${fieldsStyle ? fieldsStyle.columnGap : "取得不可"}`,
      `グリッド線色：${gridLineSettings.color}`,
      `座標形式：${coordinateType === "dms" ? "60進法" : "10進法"}`,
      line("タイトル", titleMain),
      line("年月日", headerDateTime),
      line("災害名", disasterNameInput),
      line("作成部隊", createdUnitInput),
      line("座標・グリッド", currentInfoPanel),
      `ヘッダー配置：${window.innerWidth <= 1080 ? "小画面2段" : "標準2段"}`,
      `時刻更新：${headerDateTime && headerDateTime.readOnly ? "ON" : "要確認"}`,
      `切れ判定：${fields.some(el => el.scrollWidth > el.clientWidth + 2) ? "要確認" : "正常"}`
    ];
    body.replaceChildren();
    diagnosticLines.forEach((entry, index) => {
      body.append(document.createTextNode(String(entry)));
      if (index < diagnosticLines.length - 1) body.append(document.createElement("br"));
    });
  }

  function fitHeaderInputWidth(input) {
    if (!input) return;
    input.style.width = "";
    input.style.maxWidth = "";
    input.style.fontSize = "";
    input.style.letterSpacing = "";
  }

  function adjustHeaderFieldsNoWrap() {
    [headerDateTime, document.getElementById("disasterName"), document.getElementById("createdUnit")].forEach(fitHeaderInputWidth);
    updateTitleBarHeightForHeader();
    updateFixedHeaderDiagnostic();
  }
 
  function getDateKeyFromTimestamp(timestamp) {
    const d = new Date(timestamp);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
 
  function getDateLabelFromTimestamp(timestamp) {
    const d = new Date(timestamp);
    const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${weekdays[d.getDay()]}）`;
  }
 
  function getDateTimeLabelFromTimestamp(timestamp) {
    const d = new Date(timestamp);
    const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
    return `${d.getMonth() + 1}月${d.getDate()}日（${weekdays[d.getDay()]}）${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
 
  applySharedHeaderToScreen();
  startLiveHeaderClock();
  adjustHeaderFieldsNoWrap();
  window.addEventListener("resize", adjustHeaderFieldsNoWrap);
 

  // 部隊登録: CSV様式を入力候補としてブラウザ内に一時保持する。
  // D1・災害データには部隊登録一覧そのものを保存しない。
  const VEHICLE_LIST_SESSION_KEY = "glinkVehicleListV1";
  let vehicleList = [];

  const vehicleTemplateBtn = document.getElementById("vehicleTemplateBtn");
  const vehicleImportBtn = document.getElementById("vehicleImportBtn");
  const vehicleExportBtn = document.getElementById("vehicleExportBtn");
  const vehicleCsvFileInput = document.getElementById("vehicleCsvFileInput");
  const vehicleImportStatus = document.getElementById("vehicleImportStatus");
  const vehicleSearchInput = document.getElementById("vehicleSearchInput");
  const vehicleListCount = document.getElementById("vehicleListCount");
  const vehicleListTableWrap = document.getElementById("vehicleListTableWrap");

  function normalizeVehicle(value) {
    return String(value == null ? "" : value).trim();
  }

  function vehicleKey(vehicle) {
    return [vehicle.prefecture, vehicle.organization, vehicle.jurisdiction, vehicle.vehicle]
      .map(value => normalizeVehicle(value).toLocaleLowerCase("ja-JP")).join("\u001f");
  }

  function normalizeVehicleNo(value) {
    const text = normalizeVehicle(value);
    if (!text) return "";
    const n = Number.parseInt(text, 10);
    return Number.isFinite(n) && n >= 1 ? String(n) : text;
  }

  function loadVehicleListSession() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(VEHICLE_LIST_SESSION_KEY) || "[]");
      if (Array.isArray(parsed)) vehicleList = parsed.filter(Boolean).map(v => ({
        prefecture: normalizeVehicle(v.prefecture),
        no: normalizeVehicleNo(v.no),
        organization: normalizeVehicle(v.organization),
        jurisdiction: normalizeVehicle(v.jurisdiction),
        vehicle: normalizeVehicle(v.vehicle),
        personnel: Math.max(0, Number.parseInt(v.personnel, 10) || 0)
      })).filter(v => v.vehicle);
    } catch (_) { vehicleList = []; }
  }

  function saveVehicleListSession() {
    try { sessionStorage.setItem(VEHICLE_LIST_SESSION_KEY, JSON.stringify(vehicleList)); } catch (_) {}
  }

  function parseCsvLine(line) {
    const values = [];
    let value = "", quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { value += '"'; i += 1; }
        else if (ch === '"') quoted = false;
        else value += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { values.push(value); value = ""; }
      else value += ch;
    }
    values.push(value);
    return values;
  }

  async function parseVehicleCsv(file) {
    let text = await file.text();
    text = text.replace(/^\uFEFF/, "");
    const lines = text.split(/\r?\n/).filter((line, index, all) => line.trim() || index < all.length - 1);
    if (!lines.length) throw new Error("CSVファイルが空です。");
    if (normalizeVehicle(parseCsvLine(lines[0])[0]) !== "G-Link部隊登録様式") {
      throw new Error("1行目のA列を「G-Link部隊登録様式」にしてください。");
    }
    if (lines.length < 2) throw new Error("2行目の項目行がありません。");
    const expected = ["№", "都道府県", "所属", "管轄", "車両", "人員"];
    const header = parseCsvLine(lines[1]);
    if (expected.some((name, index) => normalizeVehicle(header[index]) !== name) || header.length !== 6) {
      throw new Error("2行目の項目を「№,都道府県,所属,管轄,車両,人員」にしてください。");
    }
    const result = [];
    for (let i = 2; i < lines.length; i += 1) {
      const r = parseCsvLine(lines[i]);
      const rowNo = i + 1;
      if (r.slice(6).some(value => normalizeVehicle(value))) throw new Error(`${rowNo}行目のG列以降にデータがあります。A～F列のみ使用してください。`);
      if (!r.slice(0, 6).some(value => normalizeVehicle(value))) continue;
      const noText = normalizeVehicle(r[0]);
      const vehicle = normalizeVehicle(r[4]);
      const personnelText = normalizeVehicle(r[5]);
      if (!/^\d+$/.test(noText) || Number(noText) < 1) throw new Error(`${rowNo}行目の№は1以上の整数で入力してください。`);
      if (!vehicle) throw new Error(`${rowNo}行目の車両名が空欄です。`);
      if (personnelText && (!/^\d+$/.test(personnelText) || Number(personnelText) < 0)) throw new Error(`${rowNo}行目の人員は0以上の整数で入力してください。`);
      result.push({
        prefecture: normalizeVehicle(r[1]), no: String(Number(noText)),
        organization: normalizeVehicle(r[2]), jurisdiction: normalizeVehicle(r[3]),
        vehicle, personnel: personnelText === "" ? 0 : Number(personnelText)
      });
    }
    if (!result.length) throw new Error("登録する部隊データがありません。");
    return result;
  }

  function mergeVehicleRows(rows) {
    const indexByKey = new Map(vehicleList.map((v, i) => [vehicleKey(v), i]));
    let added = 0, updated = 0;
    rows.forEach(vehicle => {
      const key = vehicleKey(vehicle);
      if (indexByKey.has(key)) { vehicleList[indexByKey.get(key)] = vehicle; updated += 1; }
      else { indexByKey.set(key, vehicleList.length); vehicleList.push(vehicle); added += 1; }
    });
    saveVehicleListSession(); renderVehicleList();
    return { added, updated };
  }

  function csvEscape(value) {
    const text = String(value == null ? "" : value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function downloadVehicleCsv(filename, rows) {
    const title = ["G-Link部隊登録様式", "", "", "", "", ""];
    const header = ["№", "都道府県", "所属", "管轄", "車両", "人員"];
    const lines = [title, header, ...rows.map(v => [v.no, v.prefecture, v.organization, v.jurisdiction, v.vehicle, v.personnel])]
      .map(row => row.map(csvEscape).join(","));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadVehicleTemplate() {
    downloadVehicleCsv("G-Link_部隊登録様式.csv", []);
  }

  function setVehicleStatus(message, kind = "") {
    if (!vehicleImportStatus) return;
    vehicleImportStatus.textContent = message;
    vehicleImportStatus.className = "vehicleImportStatus" + (kind ? ` ${kind}` : "");
  }

  function renderVehicleList() {
    if (!vehicleListTableWrap || !vehicleListCount) return;
    const query = normalizeVehicle(vehicleSearchInput?.value).toLocaleLowerCase("ja-JP");
    const filtered = vehicleList.map((v, index) => ({ v, index })).filter(({ v }) =>
      !query || [v.prefecture, v.no, v.organization, v.jurisdiction, v.vehicle].join(" ").toLocaleLowerCase("ja-JP").includes(query));
    vehicleListCount.textContent = `部隊登録 ${vehicleList.length}台` + (query ? `（表示 ${filtered.length}台）` : "");
    if (!filtered.length) { vehicleListTableWrap.innerHTML = `<div class="vehicleEmpty">${vehicleList.length ? "検索条件に一致する車両はありません。" : "部隊登録CSVを読み込んでください。"}</div>`; return; }
    const table = document.createElement("table"); table.className = "vehicleListTable";
    table.innerHTML = "<thead><tr><th>№</th><th>都道府県</th><th>所属</th><th>管轄</th><th>車両</th><th>人員</th><th>状態</th><th>操作</th></tr></thead>";
    const tbody = document.createElement("tbody");
    const activeAssignments = getActiveVehicleAssignments();
    filtered.forEach(({ v, index }) => {
      const tr = document.createElement("tr");
      [v.no, v.prefecture, v.organization, v.jurisdiction, v.vehicle, `${v.personnel}名`].forEach(value => { const td = document.createElement("td"); td.textContent = value; tr.appendChild(td); });
      const activeNo = activeAssignments.get(vehicleKey(v));
      const stateTd = document.createElement("td"); stateTd.textContent = activeNo ? `活動中 No.${activeNo}` : "待機"; stateTd.className = activeNo ? "vehicleStateActive" : "vehicleStateReady"; tr.appendChild(stateTd);
      const action = document.createElement("td"); action.className = "vehicleActions";
      const edit = document.createElement("button"); edit.type = "button"; edit.textContent = "編集";
      edit.addEventListener("click", () => editVehicle(index));
      const del = document.createElement("button"); del.type = "button"; del.textContent = "削除";
      del.addEventListener("click", () => {
        const activeNo = getActiveVehicleAssignments().get(vehicleKey(v));
        if (activeNo) return alert(`${v.vehicle} はNo.${activeNo}で活動中のため削除できません。`);
        if (confirm(`${v.vehicle} を部隊登録から削除しますか？`)) { vehicleList.splice(index, 1); saveVehicleListSession(); renderVehicleList(); }
      });
      action.append(edit, del); tr.appendChild(action); tbody.appendChild(tr);
    });
    table.appendChild(tbody); vehicleListTableWrap.replaceChildren(table);
  }

  function editVehicle(index) {
    const current = vehicleList[index]; if (!current) return;
    const prefecture = prompt("都道府県", current.prefecture); if (prefecture === null) return;
    const no = prompt("№", current.no); if (no === null) return;
    const organization = prompt("所属", current.organization); if (organization === null) return;
    const jurisdiction = prompt("管轄", current.jurisdiction); if (jurisdiction === null) return;
    const vehicle = prompt("車両", current.vehicle); if (vehicle === null) return;
    const personnel = prompt("人員", String(current.personnel)); if (personnel === null) return;
    if (!/^\d+$/.test(normalizeVehicle(no)) || Number(no) < 1) return alert("№は1以上の整数で入力してください。");
    if (!normalizeVehicle(vehicle)) return alert("車両名は必須です。");
    if (!/^\d+$/.test(normalizeVehicle(personnel))) return alert("人員は0以上の整数で入力してください。");
    const next = { prefecture: normalizeVehicle(prefecture), no: String(Number(no)), organization: normalizeVehicle(organization), jurisdiction: normalizeVehicle(jurisdiction), vehicle: normalizeVehicle(vehicle), personnel: Number(personnel) };
    const duplicate = vehicleList.findIndex((v, i) => i !== index && vehicleKey(v) === vehicleKey(next));
    if (duplicate >= 0) return alert("同じ「都道府県・所属・管轄・車両」の車両が既にあります。");
    vehicleList[index] = next; saveVehicleListSession(); renderVehicleList();
  }

  async function importVehicleCsv(file) {
    try {
      const rows = await parseVehicleCsv(file); const result = mergeVehicleRows(rows);
      setVehicleStatus(`読込完了：新規 ${result.added}台／更新 ${result.updated}台／合計 ${vehicleList.length}台`, "success");
    } catch (error) { setVehicleStatus(error?.message || "CSVファイルを読み込めませんでした。", "error"); }
  }

  function setupVehicleListEvents() {
    loadVehicleListSession(); renderVehicleList();
    vehicleTemplateBtn?.addEventListener("click", downloadVehicleTemplate);
    vehicleExportBtn?.addEventListener("click", () => downloadVehicleCsv("G-Link_現在の部隊登録.csv", vehicleList));
    vehicleImportBtn?.addEventListener("click", () => vehicleCsvFileInput?.click());
    vehicleCsvFileInput?.addEventListener("change", async () => {
      const file = vehicleCsvFileInput.files?.[0]; if (!file) return;
      await importVehicleCsv(file);
      vehicleCsvFileInput.value = "";
    });
    vehicleSearchInput?.addEventListener("input", renderVehicleList);
  }

  let editVehicleSelection = [];
  let pendingVehicleSelection = [];

  function cloneAssignedVehicles(list) {
    return (Array.isArray(list) ? list : []).map(v => ({
      prefecture: normalizeVehicle(v.prefecture),
      no: normalizeVehicleNo(v.no),
      organization: normalizeVehicle(v.organization),
      jurisdiction: normalizeVehicle(v.jurisdiction),
      vehicle: normalizeVehicle(v.vehicle),
      personnel: Math.max(0, Number.parseInt(v.personnel, 10) || 0)
    })).filter(v => v.vehicle);
  }

  function getActiveVehicleAssignments(excludePin = null) {
    const active = new Map();
    pins.forEach(pin => {
      if (!pin || pin === excludePin || pin.data?.completed) return;
      cloneAssignedVehicles(pin.data?.assignedVehicles).forEach(v => {
        active.set(vehicleKey(v), getPinDisplayNumber(pin));
      });
    });
    return active;
  }

  function formatAssignedVehicle(v) {
    return `${v.vehicle}（${v.personnel}名）`;
  }

  function buildUnitsText(assignedVehicles, freeText) {
    const vehicleText = cloneAssignedVehicles(assignedVehicles).map(formatAssignedVehicle).join("、");
    const other = normalizeVehicle(freeText);
    return [vehicleText, other].filter(Boolean).join("、");
  }

  function renderSelectedVehiclesSummary(list = editVehicleSelection) {
    if (!selectedVehiclesSummary) return;
    const selected = cloneAssignedVehicles(list);
    if (!selected.length) {
      selectedVehiclesSummary.textContent = "選択車両なし";
      return;
    }
    selectedVehiclesSummary.replaceChildren();
    selected.forEach(v => {
      const row = document.createElement("div"); row.className = "selectedVehicleRow";
      const name = document.createElement("span"); name.textContent = v.vehicle;
      const count = document.createElement("span"); count.textContent = `${v.personnel}名`;
      row.append(name, count); selectedVehiclesSummary.appendChild(row);
    });
    const total = document.createElement("div"); total.className = "selectedVehicleTotal";
    total.textContent = `計 ${selected.length}台／${selected.reduce((sum, v) => sum + v.personnel, 0)}名`;
    selectedVehiclesSummary.appendChild(total);
  }

  function updateVehicleSelectionTotal() {
    if (!vehicleSelectTotal) return;
    vehicleSelectTotal.textContent = `${pendingVehicleSelection.length}台／${pendingVehicleSelection.reduce((sum, v) => sum + (Number(v.personnel) || 0), 0)}名`;
  }

  function renderVehicleSelectionList() {
    if (!vehicleSelectList) return;
    const query = normalizeVehicle(vehicleSelectSearch?.value).toLocaleLowerCase("ja-JP");
    const active = getActiveVehicleAssignments(selectedPin);
    const selectedMap = new Map(pendingVehicleSelection.map(v => [vehicleKey(v), v]));
    const rows = vehicleList.filter(v => !query || [v.prefecture, v.no, v.organization, v.jurisdiction, v.vehicle].join(" ").toLocaleLowerCase("ja-JP").includes(query));
    vehicleSelectList.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement("div"); empty.className = "vehicleEmpty";
      empty.textContent = vehicleList.length ? "検索条件に一致する車両はありません。" : "部隊登録CSVを読み込んでください。";
      vehicleSelectList.appendChild(empty); updateVehicleSelectionTotal(); return;
    }
    rows.forEach(v => {
      const key = vehicleKey(v); const busyNo = active.get(key); const selected = selectedMap.get(key);
      const row = document.createElement("div"); row.className = "vehicleSelectRow" + (busyNo ? " isBusy" : "");
      const check = document.createElement("input"); check.type = "checkbox"; check.checked = !!selected; check.disabled = !!busyNo;
      const identity = document.createElement("div"); identity.className = "vehicleSelectIdentity";
      const strong = document.createElement("strong"); strong.textContent = v.vehicle;
      const small = document.createElement("small"); small.textContent = [v.prefecture, v.organization, v.jurisdiction].filter(Boolean).join("｜");
      identity.append(strong, small);
      const personnel = document.createElement("div"); personnel.className = "vehicleSelectPersonnel";
      const input = document.createElement("input"); input.type = "number"; input.min = "0"; input.step = "1"; input.value = String(selected?.personnel ?? v.personnel); input.disabled = !!busyNo || !selected;
      const suffix = document.createElement("span"); suffix.textContent = "名"; personnel.append(input, suffix);
      const status = document.createElement("div"); status.className = "vehicleSelectStatus " + (busyNo ? "busy" : "ready"); status.textContent = busyNo ? `活動中 No.${busyNo}` : "待機";
      check.addEventListener("change", () => {
        if (check.checked) {
          pendingVehicleSelection.push({ ...v, personnel: Math.max(0, Number.parseInt(input.value, 10) || 0) }); input.disabled = false;
        } else {
          pendingVehicleSelection = pendingVehicleSelection.filter(item => vehicleKey(item) !== key); input.disabled = true;
        }
        updateVehicleSelectionTotal();
      });
      input.addEventListener("input", () => {
        const item = pendingVehicleSelection.find(item => vehicleKey(item) === key);
        if (item) item.personnel = Math.max(0, Number.parseInt(input.value, 10) || 0);
        updateVehicleSelectionTotal();
      });
      row.append(check, identity, personnel, status); vehicleSelectList.appendChild(row);
    });
    updateVehicleSelectionTotal();
  }

  function openVehicleSelection() {
    if (!selectedPin || !vehicleSelectModal) return;
    pendingVehicleSelection = cloneAssignedVehicles(editVehicleSelection);
    vehicleSelectSearch.value = "";
    renderVehicleSelectionList();
    vehicleSelectModal.hidden = false;
    window.requestAnimationFrame(() => vehicleSelectSearch?.focus());
  }

  function closeVehicleSelection() {
    if (vehicleSelectModal) vehicleSelectModal.hidden = true;
  }

  selectVehiclesBtn?.addEventListener("click", openVehicleSelection);
  vehicleSelectSearch?.addEventListener("input", renderVehicleSelectionList);
  cancelVehicleSelectionBtn?.addEventListener("click", closeVehicleSelection);
  closeVehicleSelectBtn?.addEventListener("click", closeVehicleSelection);
  vehicleSelectModal?.addEventListener("click", e => { if (e.target === vehicleSelectModal) closeVehicleSelection(); });
  applyVehicleSelectionBtn?.addEventListener("click", () => {
    editVehicleSelection = cloneAssignedVehicles(pendingVehicleSelection);
    renderSelectedVehiclesSummary(editVehicleSelection);
    closeVehicleSelection();
  });

  const panelNames = {
    searchPanel: "検索",
    editToolPanel: "編集",
    measurePanel: "計測",
    trackPanel: "軌跡",
    hazardPanel: "ハザード",
    layerPanel: "レイヤ",
    historyPanel: "活動一覧",
    vehiclePanel: "各種登録",
    settingPanel: "設定",
    sharePanel: "共有"
  };
 
 
  [document.getElementById("disasterName"), document.getElementById("createdUnit")].forEach(input => {
    if (!input) return;
    input.addEventListener("input", () => { syncHeaderFromScreen(); adjustHeaderFieldsNoWrap(); });
    input.addEventListener("change", () => { syncHeaderFromScreen(); adjustHeaderFieldsNoWrap(); });
  });
 
  const mapLayerLabels = {
    pale: "淡色地図",
    std: "標準地図",
    photo: "写真",
    relief: "色別標高図",
    hillshade: "陰影起伏図"
  };
 
  function setSettingSection(sectionName) {
    const isMap = sectionName === "map";
    const isCoordinate = sectionName === "coordinate";
    const isFill = sectionName === "fill";
    const isGrid = !isMap && !isCoordinate && !isFill;
    document.getElementById("openGridFillBtn")?.classList.toggle("active", isFill);
    document.getElementById("gridFillSection")?.classList.toggle("active", isFill);
    if (!isFill) endGridFillSelection();
    if (openGridSettingBtn) openGridSettingBtn.classList.toggle("active", isGrid);
    if (openMapTypeSettingBtn) openMapTypeSettingBtn.classList.toggle("active", isMap);
    if (openCoordinateSettingBtn) openCoordinateSettingBtn.classList.toggle("active", isCoordinate);
    if (gridSettingSection) gridSettingSection.classList.toggle("active", isGrid);
    if (mapTypeSettingSection) mapTypeSettingSection.classList.toggle("active", isMap);
    if (coordinateSettingSection) coordinateSettingSection.classList.toggle("active", isCoordinate);
  }
 
  function changeBaseMap(type) {
    const nextType = mapLayers[type] ? type : "pale";
    const nextLayer = mapLayers[nextType];
 
    if (baseTileLayer) {
      map.removeLayer(baseTileLayer);
    }
 
    baseTileLayer = L.tileLayer(nextLayer.url, {
      maxZoom: nextLayer.maxZoom,

      // 淡色地図を通常の濃度で表示する。
      opacity: 1,

      minZoom: 2,
      attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>',
      crossOrigin: true
    }).addTo(map);
    baseTileLayer.bringToBack();
 
    session.mapType = nextType;
    if (fixedMapType) fixedMapType.value = nextType;
    if (mapTypeStatusText) mapTypeStatusText.textContent = mapLayerLabels[nextType] || nextType;
 
    try {
      const raw = sessionStorage.getItem("disasterSession");
      if (raw) {
        const stored = JSON.parse(raw);
        stored.mapType = nextType;
        sessionStorage.setItem("disasterSession", JSON.stringify(stored));
      }
    } catch (error) {
      console.warn("地図種類の保存に失敗しました。", error);
    }
  }
 
  function setupSettingMenuEvents() {
    setupGridFillControls();
    if (openGridSettingBtn) {
      openGridSettingBtn.addEventListener("click", () => setSettingSection("grid"));
    }
    if (openMapTypeSettingBtn) {
      openMapTypeSettingBtn.addEventListener("click", () => setSettingSection("map"));
    }
    if (openCoordinateSettingBtn) {
      openCoordinateSettingBtn.addEventListener("click", () => setSettingSection("coordinate"));
    }
    if (fixedMapType) {
      fixedMapType.value = session.mapType || "pale";
      fixedMapType.addEventListener("change", () => changeBaseMap(fixedMapType.value));
    }
    changeBaseMap(session.mapType || "pale");
    setupCoordinateTypeSettingEvents();
    setSettingSection("grid");
  }
 
  function cancelDrawMode() {
    drawSettings.type = "none";
    drawType.value = "none";
    resetDrawingState();
    syncTextToolVisibility();
    updateDrawStatus();
  }
 
  function toBase64UrlFromBytes(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.slice(i, i + chunkSize));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function encodeViewerPayload(data) {
    try {
      const json = JSON.stringify(data || {});
      let binary = "";
      if (typeof TextEncoder === "function") {
        const bytes = new TextEncoder().encode(json);
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode(...bytes.slice(i, i + chunkSize));
        }
      } else {
        binary = unescape(encodeURIComponent(json));
      }
      const base64 = btoa(binary);
      return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    } catch (error) {
      console.warn("Viewer用データの生成に失敗しました。", error);
      return "";
    }
  }

  function encodeViewerPayloadPortable(data) {
    // Build023.7 Viewer共有エンジン刷新：
    // Cloudflare Pages公開環境では CompressionStream / DecompressionStream の対応差により、
    // #z=... の復号に失敗する端末がある。
    // 無料版Viewerでは端末互換性を最優先し、UTF-8 JSONをBase64URL化した #data=... 方式へ統一する。
    return { mode: "data", value: encodeViewerPayload(data) };
  }

  function compactPoint(point) {
    if (!point || typeof point.lat !== "number" || typeof point.lng !== "number") return null;
    return [Number(point.lat.toFixed(7)), Number(point.lng.toFixed(7))];
  }

  function compactBounds(bounds) {
    if (!bounds || !bounds.southWest || !bounds.northEast) return null;
    return [compactPoint(bounds.southWest), compactPoint(bounds.northEast)];
  }

  function compactText(value, max = 160) {
    const text = String(value ?? "");
    return text.length > max ? text.slice(0, max) : text;
  }

  function compactAssignedVehicles(items) {
    return (Array.isArray(items) ? items : []).map(v => [
      compactText(v?.prefecture, 40),
      compactText(v?.organization, 80),
      compactText(v?.jurisdiction, 80),
      compactText(v?.vehicle, 80),
      Math.max(0, Number(v?.personnel) || 0)
    ]).filter(v => v[3]);
  }

  function compactPin(pin) {
    const p = stripAttachmentForViewer(pin || {});
    return [
      p.type || "fire",
      Number(Number(p.lat || 0).toFixed(7)),
      Number(Number(p.lng || 0).toFixed(7)),
      p.completed ? 1 : 0,
      p.number || p.pinNo || "",
      compactText(p.gridNo, 40),
      compactText(p.awarenessLabel, 40),
      compactText(p.completedLabel, 40),
      compactText(p.incidentNo, 60),
      compactText(p.summary, 180),
      compactText(p.units, 120),
      p.injured ?? 0,
      compactText(p.disasterArea, 80),
      compactAssignedVehicles(p.assignedVehicles)
    ];
  }

  function compactLatLngArray(points) {
    return (points || []).map(compactPoint).filter(Boolean);
  }

  function compactDrawing(item) {
    const meta = item?.meta || {};
    return {
      m: {
        t: meta.type || "polyline",
        c: meta.color || "#e60000",
        w: meta.weight || 4,
        o: meta.opacity ?? 1,
        s: meta.style || "solid",
        f: meta.fillMode || "none",
        ...(meta.gridFill ? {g:meta.gridFill,fo:meta.fillOpacity} : {})
      },
      l: Array.isArray(item?.latlngs) ? item.latlngs : null,
      cc: compactPoint(item?.circleCenter),
      r: item?.radius || null,
      as: compactPoint(item?.arrowStart),
      ae: compactPoint(item?.arrowEnd)
    };
  }

  function compactMeasurement(item) {
    return {
      n: compactText(item?.name || "名称未設定", 80),
      t: item?.type || "polygon",
      s: item?.style || {},
      p: compactLatLngArray(item?.points),
      a: Math.round(item?.areaM2 || 0),
      h: Number(Number(item?.areaHa || 0).toFixed(4)),
      g: item?.gridRange || null
    };
  }

  function compactHistory(item) {
    return [
      item?.pinNo || item?.number || "",
      item?.type || "fire",
      compactText(item?.gridNo, 40),
      typeof item?.lat === "number" ? Number(item.lat.toFixed(7)) : null,
      typeof item?.lng === "number" ? Number(item.lng.toFixed(7)) : null,
      compactText(item?.awarenessLabel, 40),
      compactText(item?.completedLabel, 40),
      compactText(item?.incidentNo, 60),
      compactText(item?.summary, 180),
      compactText(item?.units, 120),
      item?.injured ?? 0,
      compactText(item?.disasterArea, 80),
      item?.completed ? 1 : 0,
      compactAssignedVehicles(item?.assignedVehicles)
    ];
  }

  function getGridLabelShareSettings() {
    const source = gridOverlay?.querySelector?.(".edgeCell:not(.blank)") || document.querySelector(".edgeCell:not(.blank)");
    let style = null;
    try {
      style = source ? window.getComputedStyle(source) : null;
    } catch (_) {
      style = null;
    }
    return {
      backgroundColor: style?.backgroundColor || "rgba(220, 38, 38, 0.92)",
      color: style?.color || "rgb(255, 255, 255)",
      borderColor: style?.borderColor || "rgba(255, 255, 255, 0.75)",
      textShadow: style?.textShadow || "rgba(0, 0, 0, 0.45) 0px 1px 2px"
    };
  }

  function compactViewerData(data) {
    const bounds = data.bounds || data.session?.bounds || null;
    const center = data.session?.center || null;
    return {
      f: "gv2",
      v: "1.6",
      b: "Build023.7",
      t: data.sharedAt || new Date().toISOString(),
      n: "現場閲覧モードは閲覧専用です。ライブ共有URLでは最新情報を取得できます。",
      c: data.coordinateType || "dms",
      h: [data.header?.dateTime || "", data.header?.disasterName || "", data.header?.createdUnit || ""],
      s: [compactBounds(bounds), compactPoint(center), data.session?.zoom || 13, data.mapType || data.session?.mapType || "pale", data.gridSize || data.session?.gridSize || 0],
      g: data.gridLineSettings || {},
      gl: data.gridLabelSettings || {},
      l: data.session?.layerVisibility || data.layerVisibility || {},
      hz: data.hazardSettings || null,
      p: (data.pins || []).map(compactPin),
      d: (data.drawings || []).map(compactDrawing),
      y: (data.texts || []).map(item => [compactText(item.text,200),Number(item.lat),Number(item.lng),compactText(item.color||"#e60000",12),item.backgroundEnabled!==false,compactText(item.backgroundColor||"#ffffff",12),compactText(item.fontFamily||"sans-serif",12),Number(item.fontSize||28),item.bold!==false,compactText(item.orientation||"horizontal",12),Number(item.boxWidth||240),Number(item.boxHeight||80),Number.isFinite(Number(item.backgroundOpacity))?Math.max(0,Math.min(1,Number(item.backgroundOpacity))):1]),
      x: (data.tracks || []).map(item => [compactText(item.name, 60), compactText(item.color || "#facc15", 12), Number(item.weight || 5), Number(item.opacity ?? 1), (item.points || []).map(compactPoint)]),
      m: (data.measurements || []).map(compactMeasurement),
      a: (data.activityHistory || []).map(compactHistory),
      w: data.water || []
    };
  }

  function getViewerBaseUrl() {
    // Build021 Web公開対応：
    // fixed.html のURL形式に依存せず、常に同じ階層の viewer.html を指す。
    // これにより Cloudflare Pages上でも Viewer URL が fixed.html へ戻る事故を防ぐ。
    try {
      const url = new URL("viewer.html", window.location.href);
      url.search = "";
      url.hash = "";
      return url.toString();
    } catch (error) {
      return "viewer.html";
    }
  }

  function stripAttachmentForViewer(pin) {
    const copy = { ...(pin || {}) };
    delete copy.attachmentDataUrl;
    delete copy.attachment;
    delete copy.attachmentPreview;
    delete copy.attachmentInfo;
    return copy;
  }

  function buildViewerShareData() {
    const savedBounds = plainBoundsFromAnyBounds(fixedBounds) || plainBoundsFromAnyBounds(session.bounds);
    const currentMapType = fixedMapType ? fixedMapType.value : (session.mapType || "pale");
    const currentGridSize = Number(session.gridSize || 0);
    const mapReady = !!(map && map._loaded);
    const currentCenter = mapReady ? map.getCenter() : session.center;
    const currentZoom = mapReady ? map.getZoom() : session.zoom;
    const savedCenter = plainCenterFromAnyCenter(currentCenter) || plainCenterFromAnyCenter(session.center);

    // Build017 QR読取安定化：
    // Viewer用URLへ保存するデータを閲覧に必要な最小構成へ圧縮する。
    // 写真のDataURL等を含めるとURLが長大化し、QRコードの読取不能原因になるため除外する。
    return {
      appName: "G-Link Standard",
      format: "glink-viewer",
      version: "1.6",
      build: "Build023.9",
      viewerMode: true,
      sharedAt: new Date().toISOString(),
      notice: "現場閲覧モードは閲覧専用です。ライブ共有URLでは最新情報を取得できます。",
      coordinateType,
      header: saveSharedHeader(getCurrentHeaderFromScreen()),
      session: {
        bounds: savedBounds,
        center: savedCenter,
        zoom: currentZoom,
        mapType: currentMapType,
        gridSize: currentGridSize,
        coordinateType,
        layerVisibility: { ...layerVisibility }
      },
      mapType: currentMapType,
      gridSize: currentGridSize,
      bounds: savedBounds,
      gridLineSettings: { ...gridLineSettings },
      gridLabelSettings: getGridLabelShareSettings(),
      hazardSettings: typeof getHazardSettings === "function" ? getHazardSettings() : null,
      pins: serializePins().map(stripAttachmentForViewer),
      drawings: serializeDrawings(),
      texts: serializeTexts(),
      tracks: serializeTracks(),
      measurements: serializeMeasurements(),
      activityHistory: activityHistory.map(item => ({ ...item })),
      water: typeof window.glinkGetViewerWater === "function" ? window.glinkGetViewerWater() : []
    };
  }

  async function getCurrentShareUrl() {
    const compact = compactViewerData(buildViewerShareData());
    const encoded = encodeViewerPayloadPortable(compact);
    if (!encoded.value) return getViewerBaseUrl();
    try {
      // 同一端末・同一ブラウザでViewerを開く場合の保険として、直近データをlocalStorageにも退避する。
      // 別端末共有ではURL内の #data=... を使用するため、外部DBや専用サーバーは不要。
      localStorage.setItem("glinkViewerLastData", JSON.stringify(compact));
    } catch (error) {
      console.warn("Viewer用データの一時保存に失敗しました。", error);
    }
    return `${getViewerBaseUrl()}#${encoded.mode}=${encoded.value}`;
  }

  const LIVE_SHARE_STORAGE_KEY = "gLinkLiveShareState";
  let liveShareState = null;
  let liveShareRequestInFlight = false;
  const liveAutoSendSettings = document.getElementById("liveAutoSendSettings");
  const liveAutoSendInterval = document.getElementById("liveAutoSendInterval");
  let approvedLiveAutoSendSeconds = 0;
  let liveAutoSendConfirmationPending = false;
  let liveAutoSendTimer = null;
  let liveChangeMonitorTimer = null;
  let lastObservedLiveSignature = "";
  let lastSentLiveSignature = "";

  function readStandardAuthState() {
    for (const [store, key] of [[sessionStorage, "gLink_standardAuthSession"], [localStorage, "gLink_standardAuthRemembered"]]) {
      try {
        const raw = store.getItem(key);
        if (raw) return JSON.parse(raw);
      } catch (error) {}
    }
    return null;
  }

  function getLiveApiBase() {
    return window.GLinkLicense?.portalBase || "https://g-link-portal.pages.dev";
  }

  function makeLiveViewerUrl(shareId) {
    try {
      const url = new URL(getViewerBaseUrl());
      url.searchParams.set("live", shareId);
      url.hash = "";
      return url.toString();
    } catch (error) {
      return `viewer.html?live=${encodeURIComponent(shareId)}`;
    }
  }

  function saveLiveShareState(state) {
    if (liveShareState?.shareId !== state?.shareId) {
      if (liveViewerCount) liveViewerCount.textContent = "未確認";
      if (liveLastReceivedAt) liveLastReceivedAt.textContent = "-";
      if (liveMetricsCheckedAt) liveMetricsCheckedAt.textContent = "未確認（手動で確認してください）";
    }
    liveShareState = state || null;
    try {
      if (state) localStorage.setItem(LIVE_SHARE_STORAGE_KEY, JSON.stringify(state));
      else localStorage.removeItem(LIVE_SHARE_STORAGE_KEY);
    } catch (error) {}
    renderLiveShareState();
  }

  function loadLiveShareState() {
    try {
      const raw = localStorage.getItem(LIVE_SHARE_STORAGE_KEY);
      if (raw) liveShareState = JSON.parse(raw);
    } catch (error) {
      liveShareState = null;
    }
    renderLiveShareState();
  }

  function formatLiveTime(value) {
    const d = new Date(value || "");
    if (Number.isNaN(d.getTime())) return "-";
    return `${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getDate()).padStart(2,"0")} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}:${String(d.getSeconds()).padStart(2,"0")}`;
  }

  function isLiveAutoSendEnabled() {
    return Boolean(liveAutoSendCheckbox?.checked && [10,30,60].includes(approvedLiveAutoSendSeconds));
  }

  function setLiveBadge(kind, text) {
    if (!liveShareStateBadge) return;
    liveShareStateBadge.classList.remove("isActive","isStopped","isSending","isError");
    liveShareStateBadge.classList.add(kind === "sending" ? "isSending" : kind === "error" ? "isError" : kind === "active" ? "isActive" : "isStopped");
    liveShareStateBadge.textContent = text || (kind === "active" ? "接続中" : kind === "sending" ? "送信中" : kind === "error" ? "通信エラー" : "停止中");
  }

  function createLivePayloadSnapshot() {
    const payload = compactViewerData(buildViewerShareData());
    // sharedAt由来の t は送信時刻で毎回変化するため、編集差分の比較対象から除外する。
    // 実際に送信するpayloadには t を残し、Viewerの最終更新時刻として利用する。
    const signaturePayload = { ...payload };
    delete signaturePayload.t;
    return {payload, signature:JSON.stringify(signaturePayload)};
  }

  function clearLiveAutoSendTimer() {
    if (liveAutoSendTimer) clearTimeout(liveAutoSendTimer);
    liveAutoSendTimer = null;
  }

  function scheduleLiveAutoSend() {
    if (liveAutoSendTimer || !liveShareState?.shareId || liveShareState.active === false || !isLiveAutoSendEnabled()) return;
    liveAutoSendTimer = setTimeout(async () => {
      liveAutoSendTimer = null;
      if (!isLiveAutoSendEnabled() || liveShareState?.active === false || liveShareRequestInFlight) return;
      try {
        const snapshot = createLivePayloadSnapshot();
        if (snapshot.signature !== lastSentLiveSignature) await updateLiveShare({automatic:true, snapshot});
      } catch (error) {
        console.warn("ライブ共有の自動送信に失敗しました。", error);
      }
    }, approvedLiveAutoSendSeconds * 1000);
  }

  function monitorLiveShareChanges() {
    if (!liveShareState?.shareId || liveShareState.active === false || !isLiveAutoSendEnabled() || liveShareRequestInFlight) return;
    try {
      const snapshot = createLivePayloadSnapshot();
      lastObservedLiveSignature = snapshot.signature;
      if (snapshot.signature !== lastSentLiveSignature) scheduleLiveAutoSend();
      else clearLiveAutoSendTimer();
    } catch (error) {
      console.warn("ライブ共有の変更検知に失敗しました。", error);
    }
  }

  async function refreshLiveShareMetrics() {
    if (!liveShareState?.shareId || liveShareState.active === false || liveMetricsRequestInFlight) return;
    liveMetricsRequestInFlight = true;
    if (refreshLiveMetricsBtn) refreshLiveMetricsBtn.disabled = true;
    try {
      const data = await callLiveShareApi("/api/app/live-share/status", {shareId:liveShareState.shareId});
      if (liveViewerCount) liveViewerCount.textContent = `約${Number(data.viewerCount || 0)}台`;
      if (liveMetricsCheckedAt) liveMetricsCheckedAt.textContent = `確認時刻：${formatLiveTime(new Date().toISOString())}`;
      if (liveLastReceivedAt) liveLastReceivedAt.textContent = data.lastReceivedAt ? formatLiveTime(data.lastReceivedAt) : "-";
    } catch (error) {
      console.warn("ライブ共有状況の取得に失敗しました。", error);
      if (liveMetricsCheckedAt) liveMetricsCheckedAt.textContent = "確認に失敗しました。再度確認してください。";
    } finally {
      liveMetricsRequestInFlight = false;
      if (refreshLiveMetricsBtn) refreshLiveMetricsBtn.disabled = false;
    }
  }

  function startLiveShareBackgroundTasks() {
    if (!liveChangeMonitorTimer) liveChangeMonitorTimer = setInterval(monitorLiveShareChanges, 1000);
  }

  function stopLiveShareBackgroundTasks() {
    clearLiveAutoSendTimer();
    if (liveChangeMonitorTimer) clearInterval(liveChangeMonitorTimer);
    liveChangeMonitorTimer = null;
    lastObservedLiveSignature = "";
    lastSentLiveSignature = "";
  }

  function renderLiveShareState() {
    const active = Boolean(liveShareState?.shareId && liveShareState?.active !== false);
    setLiveBadge(active ? "active" : "stopped", active ? "接続中" : "停止中");
    if (liveShareUpdatedAt) {
      liveShareUpdatedAt.textContent = liveShareState?.shareId ? `最終送信：${formatLiveTime(liveShareState.updatedAt)}` : "ライブ共有は開始されていません。";
    }
    if (liveAutoSendRow) liveAutoSendRow.hidden = !active;
    if (liveShareMetrics) liveShareMetrics.hidden = !active;
    if (refreshLiveMetricsBtn) refreshLiveMetricsBtn.hidden = !active;
    if (liveMetricsCheckedAt) liveMetricsCheckedAt.hidden = !active;
    if (liveLastSentAt) liveLastSentAt.textContent = liveShareState?.updatedAt ? formatLiveTime(liveShareState.updatedAt) : "-";
    if (startLiveShareBtn) startLiveShareBtn.hidden = active;
    if (updateLiveShareBtn) updateLiveShareBtn.hidden = !active;
    if (stopLiveShareBtn) stopLiveShareBtn.hidden = !active;
    if (endLiveShareBtn) endLiveShareBtn.hidden = !liveShareState?.shareId;
    if (liveShareOutput) liveShareOutput.hidden = !liveShareState?.shareId;
    if (liveShareState?.shareId) {
      const url = liveShareState.viewerUrl || makeLiveViewerUrl(liveShareState.shareId);
      if (shareUrlInput) shareUrlInput.value = url;
      renderShareQr(url);
    } else {
      if (shareUrlInput) shareUrlInput.value = "";
      if (shareQrCode) shareQrCode.innerHTML = "";
    }
  }

  async function callLiveShareApi(path, body) {
    const auth = readStandardAuthState();
    if (!auth?.token) throw new Error("利用機関の認証情報を確認できません。再ログインしてください。");
    const response = await fetch(`${getLiveApiBase()}${path}`, {
      method: "POST",
      headers: {"Content-Type":"application/json", "Authorization":`Bearer ${auth.token}`},
      body: JSON.stringify(body || {}),
      cache: "no-store"
    });
    let data = {};
    try { data = await response.json(); } catch (error) {}
    if (!response.ok) {
      const error = new Error(data.message || `ライブ共有APIエラー（HTTP ${response.status}）`);
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  async function startLiveShare() {
    if (liveShareRequestInFlight) return;
    liveShareRequestInFlight = true;
    if (startLiveShareBtn) startLiveShareBtn.disabled = true;
    setShareStatus("ライブ共有を開始しています。", false);
    try {
      const payload = compactViewerData(buildViewerShareData());
      const data = await callLiveShareApi("/api/app/live-share/start", {payload});
      const viewerUrl = makeLiveViewerUrl(data.shareId);
      saveLiveShareState({shareId:data.shareId, viewerUrl, updatedAt:data.updatedAt, expiresAt:data.expiresAt, active:true});
      const initialSnapshot = createLivePayloadSnapshot();
      lastObservedLiveSignature = initialSnapshot.signature;
      lastSentLiveSignature = initialSnapshot.signature;
      startLiveShareBackgroundTasks();
      setShareStatus("ライブ共有を開始しました。URLとQRコードは以後そのまま使用できます。", false);
    } catch (error) {
      console.error("ライブ共有開始に失敗しました。", error);
      setShareStatus(error.message || "ライブ共有の開始に失敗しました。", true);
    } finally {
      liveShareRequestInFlight = false;
      if (startLiveShareBtn) startLiveShareBtn.disabled = false;
    }
  }

  async function updateLiveShare(options = {}) {
    if (!liveShareState?.shareId || liveShareRequestInFlight) return;
    const automatic = Boolean(options.automatic);
    liveShareRequestInFlight = true;
    if (updateLiveShareBtn) updateLiveShareBtn.disabled = true;
    setLiveBadge("sending", automatic ? "自動送信中" : "送信中");
    if (!automatic) setShareStatus("最新情報を送信しています。", false);
    try {
      const snapshot = options.snapshot || createLivePayloadSnapshot();
      const payload = snapshot.payload;
      const data = await callLiveShareApi("/api/app/live-share/update", {shareId:liveShareState.shareId, payload});
      saveLiveShareState({...liveShareState, updatedAt:data.updatedAt, expiresAt:data.expiresAt, active:true});
      lastSentLiveSignature = snapshot.signature;
      lastObservedLiveSignature = snapshot.signature;
      if (liveLastSentAt) liveLastSentAt.textContent = formatLiveTime(data.updatedAt);
      if (!automatic) setShareStatus("最新情報を送信しました。Viewerは同じURLで最新状態を取得できます。", false);
    } catch (error) {
      console.error("ライブ共有更新に失敗しました。", error);
      if (error.status === 404) saveLiveShareState(null);
      setLiveBadge("error", "通信エラー");
      setShareStatus(error.message || "最新情報の送信に失敗しました。", true);
    } finally {
      liveShareRequestInFlight = false;
      if (liveShareState?.shareId) setLiveBadge("active", "接続中");
      if (updateLiveShareBtn) updateLiveShareBtn.disabled = false;
    }
  }

  async function stopLiveShare() {
    if (!liveShareState?.shareId || liveShareRequestInFlight) return;
    if (!window.confirm("ライブ共有を停止しますか？停止後も閲覧ページには最終送信時点の情報が表示されますが、それ以降の更新は反映されません。")) return;
    liveShareRequestInFlight = true;
    if (stopLiveShareBtn) stopLiveShareBtn.disabled = true;
    try {
      await callLiveShareApi("/api/app/live-share/stop", {shareId:liveShareState.shareId});
      stopLiveShareBackgroundTasks();
      saveLiveShareState({...liveShareState, active:false, stoppedAt:new Date().toISOString()});
      setShareStatus("ライブ共有を停止しました。閲覧ページは最終送信時点の情報を保持します。", false);
    } catch (error) {
      console.error("ライブ共有停止に失敗しました。", error);
      if (error.status === 404) saveLiveShareState(null);
      setShareStatus(error.message || "ライブ共有の停止に失敗しました。", true);
    } finally {
      liveShareRequestInFlight = false;
      if (stopLiveShareBtn) stopLiveShareBtn.disabled = false;
    }
  }

  async function endLiveShare() {
    if (!liveShareState?.shareId || liveShareRequestInFlight) return;
    const confirmed = window.confirm(
      "共有を完全終了しますか？\n\n完全終了すると、現在の共有URL・QRコードからは閲覧できなくなり、サーバー上の共有データも削除されます。\nこの操作は元に戻せません。"
    );
    if (!confirmed) return;
    liveShareRequestInFlight = true;
    if (endLiveShareBtn) endLiveShareBtn.disabled = true;
    if (stopLiveShareBtn) stopLiveShareBtn.disabled = true;
    if (updateLiveShareBtn) updateLiveShareBtn.disabled = true;
    try {
      await callLiveShareApi("/api/app/live-share/end", {shareId:liveShareState.shareId});
      stopLiveShareBackgroundTasks();
      saveLiveShareState(null);
      setShareStatus("共有を完全終了しました。以前の共有URL・QRコードからは閲覧できません。", false);
    } catch (error) {
      console.error("ライブ共有の完全終了に失敗しました。", error);
      if (error.status === 404) {
        stopLiveShareBackgroundTasks();
        saveLiveShareState(null);
        setShareStatus("共有はすでに終了しています。", false);
      } else {
        setShareStatus(error.message || "共有の完全終了に失敗しました。", true);
      }
    } finally {
      liveShareRequestInFlight = false;
      if (endLiveShareBtn) endLiveShareBtn.disabled = false;
      if (stopLiveShareBtn) stopLiveShareBtn.disabled = false;
      if (updateLiveShareBtn) updateLiveShareBtn.disabled = false;
    }
  }

  function setShareStatus(message, isError = false) {
    if (!shareCopyStatus) return;
    shareCopyStatus.textContent = message || "";
    shareCopyStatus.style.color = isError ? "#b91c1c" : "#166534";
    if (message) {
      window.setTimeout(() => {
        if (shareCopyStatus && shareCopyStatus.textContent === message) {
          shareCopyStatus.textContent = "";
        }
      }, 2500);
    }
  }

  function renderShareQr(url) {
    if (!shareQrCode) return;
    shareQrCode.innerHTML = "";

    if (!url) {
      shareQrCode.innerHTML = '<div class="shareQrFallback">共有URLを取得できませんでした。</div>';
      return;
    }

    if (typeof QRCode === "function") {
      try {
        new QRCode(shareQrCode, {
          text: url,
          width: 216,
          height: 216,
          colorDark: "#111111",
          colorLight: "#ffffff",
          correctLevel: QRCode.CorrectLevel.L
        });
        return;
      } catch (error) {
        console.warn("QRコード生成に失敗しました。", error);
      }
    }

    shareQrCode.innerHTML = '<div class="shareQrFallback">QRコード生成ライブラリを読み込めませんでした。ネットワーク接続を確認してください。URLコピーは利用できます。</div>';
  }

  async function updateSharePanel() {
    renderLiveShareState();
    if (!liveShareState?.shareId) {
      setShareStatus("「ライブ共有を開始」を押すと、固定URLとQRコードを発行します。", false);
    }
  }

  function fallbackCopyText(text) {
    const temp = document.createElement("textarea");
    temp.value = text;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.left = "-9999px";
    document.body.appendChild(temp);
    temp.select();
    temp.setSelectionRange(0, temp.value.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    document.body.removeChild(temp);
    return ok;
  }

  async function copyShareUrl() {
    let url = shareUrlInput ? shareUrlInput.value : "";
    if (!url || url === "共有URLを生成中です...") url = await getCurrentShareUrl();
    if (!url) {
      setShareStatus("コピーするURLがありません。", true);
      return;
    }

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
        setShareStatus("共有URLをコピーしました。", false);
        return;
      }
    } catch (error) {
      console.warn("Clipboard APIでのコピーに失敗しました。", error);
    }

    if (fallbackCopyText(url)) {
      setShareStatus("共有URLをコピーしました。", false);
    } else {
      setShareStatus("自動コピーできませんでした。URLを選択して手動でコピーしてください。", true);
      if (shareUrlInput) shareUrlInput.select();
    }
  }

  function sanitizeFileNamePart(value) {
    return String(value || "")
      .trim()
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 40);
  }

  function buildQrFileName() {
    const disaster = sanitizeFileNamePart(disasterName ? disasterName.value : "");
    const unit = sanitizeFileNamePart(createdUnit ? createdUnit.value : "");
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
    const parts = [disaster, unit, "共有QR", stamp].filter(Boolean);
    return `${parts.join("_") || `G-Link_共有QR_${stamp}`}.png`;
  }

  function getShareQrDataUrl() {
    if (!shareQrCode) return "";
    const canvas = shareQrCode.querySelector("canvas");
    if (canvas && typeof canvas.toDataURL === "function") {
      try {
        return canvas.toDataURL("image/png");
      } catch (error) {
        console.warn("QRコード画像の取得に失敗しました。", error);
      }
    }

    const image = shareQrCode.querySelector("img");
    if (image && image.src) {
      return image.src;
    }

    return "";
  }


  async function openViewerPreview() {
    let url = shareUrlInput ? shareUrlInput.value : "";
    if (!url || url === "共有URLを生成中です...") {
      url = await getCurrentShareUrl();
      if (shareUrlInput) shareUrlInput.value = url;
      renderShareQr(url);
    }
    if (!url) {
      setShareStatus("Viewerを開くURLがありません。", true);
      return;
    }
    const viewerWindow = window.open(url, "_blank", "noopener");
    if (!viewerWindow) {
      setShareStatus("Viewerを開けませんでした。ポップアップブロックを許可してください。", true);
    }
  }

  async function saveShareQrImage() {
    let url = shareUrlInput ? shareUrlInput.value : "";
    if (!url || url === "共有URLを生成中です...") url = await getCurrentShareUrl();
    if (!url) {
      setShareStatus("保存するQRコードのURLがありません。", true);
      return;
    }

    if (!shareQrCode || !shareQrCode.querySelector("canvas, img")) {
      renderShareQr(url);
    }

    const dataUrl = getShareQrDataUrl();
    if (!dataUrl) {
      setShareStatus("QR画像を保存できませんでした。QRコードを更新してから再度お試しください。", true);
      return;
    }

    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = buildQrFileName();
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShareStatus("QR画像を保存しました。", false);
  }

  function confirmLiveAutoSend(seconds) {
    const message = `変更がある場合、${seconds}秒間隔で共有データを送信します。編集頻度やデータ量によってはCloudflareの無料上限に達し、利用できなくなる恐れがあります。有効にしますか？`;
    const dialog = document.getElementById("liveAutoSendWarning");
    if (!dialog?.showModal) return Promise.resolve(window.confirm(message));
    document.getElementById("liveAutoSendWarningText").textContent = message;
    return new Promise(resolve => {
      const ok = document.getElementById("liveAutoSendWarningOk");
      const cancel = document.getElementById("liveAutoSendWarningCancel");
      const finish = accepted => { dialog.close(); ok.onclick = null; cancel.onclick = null; dialog.oncancel = null; resolve(accepted); };
      ok.onclick = () => finish(true);
      cancel.onclick = () => finish(false);
      dialog.oncancel = event => { event.preventDefault(); finish(false); };
      dialog.showModal();
    });
  }

  function setupSharePanelEvents() {
    if (liveAutoSendCheckbox) liveAutoSendCheckbox.checked = false;
    approvedLiveAutoSendSeconds = 0;
    if (liveAutoSendInterval) { liveAutoSendInterval.value = ""; liveAutoSendInterval.disabled = true; }
    if (liveAutoSendSettings) liveAutoSendSettings.hidden = true;
    loadLiveShareState();
    if (liveShareState?.shareId) {
      try {
        const snapshot = createLivePayloadSnapshot();
        lastObservedLiveSignature = snapshot.signature;
        lastSentLiveSignature = snapshot.signature;
      } catch (error) {}
      startLiveShareBackgroundTasks();
    }
    if (liveAutoSendCheckbox) liveAutoSendCheckbox.addEventListener("change", () => {
      clearLiveAutoSendTimer();
      approvedLiveAutoSendSeconds = 0;
      if (liveAutoSendSettings) liveAutoSendSettings.hidden = !liveAutoSendCheckbox.checked;
      if (liveAutoSendInterval) { liveAutoSendInterval.value = ""; liveAutoSendInterval.disabled = !liveAutoSendCheckbox.checked; }
      setShareStatus(liveAutoSendCheckbox.checked ? "送信間隔を選択してください。" : "自動送信を停止しました。", false);
    });
    if (liveAutoSendInterval) liveAutoSendInterval.addEventListener("change", async () => {
      if (liveAutoSendConfirmationPending) return;
      const seconds = Number(liveAutoSendInterval.value);
      if (![10,30,60].includes(seconds)) return;
      const previous = approvedLiveAutoSendSeconds;
      clearLiveAutoSendTimer();
      approvedLiveAutoSendSeconds = 0;
      liveAutoSendConfirmationPending = true;
      const ok = await confirmLiveAutoSend(seconds);
      liveAutoSendConfirmationPending = false;
      if (!liveAutoSendCheckbox.checked) return;
      approvedLiveAutoSendSeconds = ok ? seconds : previous;
      liveAutoSendInterval.value = approvedLiveAutoSendSeconds ? String(approvedLiveAutoSendSeconds) : "";
      if (!approvedLiveAutoSendSeconds) {
        liveAutoSendCheckbox.checked = false;
        liveAutoSendInterval.disabled = true;
        if (liveAutoSendSettings) liveAutoSendSettings.hidden = true;
      }
      if (isLiveAutoSendEnabled()) monitorLiveShareChanges();
      setShareStatus(isLiveAutoSendEnabled() ? `自動送信を${approvedLiveAutoSendSeconds}秒間隔で有効にしました。` : "自動送信はOFFです。", false);
    });
    if (refreshLiveMetricsBtn) refreshLiveMetricsBtn.addEventListener("click", refreshLiveShareMetrics);
    if (startLiveShareBtn) startLiveShareBtn.addEventListener("click", startLiveShare);
    if (updateLiveShareBtn) updateLiveShareBtn.addEventListener("click", updateLiveShare);
    if (stopLiveShareBtn) stopLiveShareBtn.addEventListener("click", stopLiveShare);
    if (endLiveShareBtn) endLiveShareBtn.addEventListener("click", endLiveShare);
    if (copyShareUrlBtn) {
      copyShareUrlBtn.addEventListener("click", copyShareUrl);
    }
    if (refreshShareQrBtn) {
      refreshShareQrBtn.addEventListener("click", async () => {
        await updateSharePanel();
        setShareStatus("URL・QRコードを更新しました。", false);
      });
    }
    if (saveShareQrBtn) {
      saveShareQrBtn.addEventListener("click", saveShareQrImage);
    }
    if (openViewerBtn) {
      openViewerBtn.addEventListener("click", openViewerPreview);
    }
    if (shareUrlInput) {
      shareUrlInput.addEventListener("focus", () => shareUrlInput.select());
      shareUrlInput.addEventListener("click", () => shareUrlInput.select());
    }
    // Build017修正：起動直後は地図の中心・ズームが未確定のため、
    // 共有URL生成（buildGlinkData）を実行しない。
    // 共有パネルを開いた時、または更新ボタンを押した時に生成する。
  }

  function openToolPanel(panelId) {
    if (panelId !== "settingPanel") endGridFillSelection();
    if (panelId !== "editToolPanel") {
      cancelDrawMode();
    }
 
    if (panelId !== "measurePanel" && typeof setMeasureMode === "function") {
      setMeasureMode(false);
    }
 
    panelContents.forEach(panel => panel.classList.remove("active"));
    toolButtons.forEach(btn => btn.classList.remove("active"));
 
    const targetPanel = document.getElementById(panelId);
    if (targetPanel) targetPanel.classList.add("active");
 
    const targetButton = document.querySelector(`.toolBtn[data-panel="${panelId}"]`);
    if (targetButton) targetButton.classList.add("active");
 
    panelTitle.textContent = panelNames[panelId] || "ツール";
    toolPanel.style.display = "block";

    if (panelId === "sharePanel") {
      updateSharePanel();
    }
    if (panelId === "historyPanel") {
      renderActivityHistory();
    }
    if (panelId === "measurePanel") {
      measureSummaryManuallyHidden = false;
      updateMeasureSummaryBanner();
    }
  }
 
  function closeToolPanelFunc() {
    endGridFillSelection();
    cancelDrawMode();
    toolPanel.style.display = "none";
    toolButtons.forEach(btn => btn.classList.remove("active"));
    panelContents.forEach(panel => panel.classList.remove("active"));
  }
 
  async function captureMapPreviewImage() {
    // Version1.6.1 Build006
    // 保存センターでは地図・グリッドを再計算せず、指揮本部モードで見えている
    // 「グリッド図の完成形」を1枚のPNGとして渡す。
    // html2canvasで地図タイルのみを取得し、その後に指揮本部モードと同じ座標から
    // グリッド線・赤ラベルをCanvasへ直接描画することで、保存センター側のズレを根本的に防止する。
    if (typeof html2canvas !== "function") return null;
 
    const target = document.getElementById("mapContainer");
    const overlay = document.getElementById("gridOverlay");
    if (!target || !overlay || !map) return null;
 
    const info = getGridInfo();
    if (!info) return null;

    // Version2026.08.03 Build1730:
    // グリッドレイヤを非表示にすると overlay が display:none となり、外周セルの
    // getBoundingClientRect() が全て0になってプレビュー切り出し範囲を取得できなかった。
    // 保存画像へグリッドを描くかどうかとは分離し、範囲計算中だけDOMをレイアウトへ戻す。
    const overlayGeometryState = {
      display: overlay.style.display,
      visibility: overlay.style.visibility
    };
    let overlayGeometryRestored = false;
    const restoreOverlayGeometryState = () => {
      if (overlayGeometryRestored) return;
      overlayGeometryRestored = true;
      overlay.style.display = overlayGeometryState.display;
      overlay.style.visibility = overlayGeometryState.visibility;
    };
    overlay.style.display = "";
    overlay.style.visibility = "hidden";
 
    // 現在の地図サイズ・グリッドを最新化してから取得する。
    try {
      map.invalidateSize(false);
      drawGridLines();
      drawGridOverlay();
      // drawGridOverlay側で表示状態を戻す場合があるため、範囲取得用の状態を再保証する。
      overlay.style.display = "";
      overlay.style.visibility = "hidden";
    } catch (error) {
      restoreOverlayGeometryState();
      console.warn("グリッド図の更新に失敗しました。", error);
      return null;
    }
 
    await new Promise(resolve => setTimeout(resolve, 250));
 
    const edgeCells = Array.from(overlay.querySelectorAll(".edgeCell"));
    if (!edgeCells.length) {
      restoreOverlayGeometryState();
      return null;
    }
 
    function getCropRect() {
      const targetRect = target.getBoundingClientRect();
      let minLeft = Infinity;
      let minTop = Infinity;
      let maxRight = -Infinity;
      let maxBottom = -Infinity;
 
      edgeCells.forEach(cell => {
        const rect = cell.getBoundingClientRect();
        minLeft = Math.min(minLeft, rect.left - targetRect.left);
        minTop = Math.min(minTop, rect.top - targetRect.top);
        maxRight = Math.max(maxRight, rect.right - targetRect.left);
        maxBottom = Math.max(maxBottom, rect.bottom - targetRect.top);
      });
 
      if (!Number.isFinite(minLeft) || !Number.isFinite(minTop) || !Number.isFinite(maxRight) || !Number.isFinite(maxBottom)) {
        return null;
      }
 
      // はみ出し防止を優先し、赤ラベル外周の内外を含めた範囲だけを切り出す。
      // 余白は0に近くし、線欠け防止分のみ1px残す。
      const padding = 1;
      const x = Math.max(0, Math.floor(minLeft - padding));
      const y = Math.max(0, Math.floor(minTop - padding));
      const right = Math.min(targetRect.width, Math.ceil(maxRight + padding));
      const bottom = Math.min(targetRect.height, Math.ceil(maxBottom + padding));
 
      return {
        x,
        y,
        width: Math.max(1, right - x),
        height: Math.max(1, bottom - y)
      };
    }
 
    function hideGridForBaseCapture() {
      const restoreItems = [];
 
      // 赤ラベルは後でCanvasへ正確に描くため、ベース取得時は非表示にする。
      restoreItems.push({
        restore: () => { overlay.style.visibility = overlay.dataset._oldVisibility || ""; delete overlay.dataset._oldVisibility; }
      });
      overlay.dataset._oldVisibility = overlay.style.visibility || "";
      overlay.style.visibility = "hidden";
 
      // グリッド線も後でCanvasへ正確に描くため、ベース取得時は非表示にする。
      if (gridLayer && typeof gridLayer.eachLayer === "function") {
        gridLayer.eachLayer(layer => {
          if (!layer || typeof layer.setStyle !== "function") return;
          const old = {
            opacity: layer.options?.opacity,
            fillOpacity: layer.options?.fillOpacity
          };
          restoreItems.push({
            restore: () => layer.setStyle({ opacity: old.opacity ?? gridLineSettings.opacity, fillOpacity: old.fillOpacity ?? 0 })
          });
          layer.setStyle({ opacity: 0, fillOpacity: 0 });
        });
      }
 
      // ピンはhtml2canvas任せにすると色が暗く見える場合があるため、
      // ベース取得時は非表示にし、後段で指揮本部モードと同じ色をCanvasへ直接焼き込む。
      if (pinLayer && typeof pinLayer.eachLayer === "function") {
        pinLayer.eachLayer(layer => {
          const el = layer && typeof layer.getElement === "function" ? layer.getElement() : null;
          if (!el) return;
          const oldVisibility = el.style.visibility || "";
          restoreItems.push({ restore: () => { el.style.visibility = oldVisibility; } });
          el.style.visibility = "hidden";
        });
      }
 
      // Build016 保存センター最終修正
      // 編集図形・計測図形はSVGのDOM取得に任せると、保存センターのプレビューで
      // 欠落・ズレが出る場合があるため、ベース取得時は非表示にしてCanvasへ手描きする。
      [drawingLayer, measureLayer, trackLayer].forEach(layerGroup => {
        if (!layerGroup || typeof layerGroup.eachLayer !== "function") return;
        layerGroup.eachLayer(layer => {
          if (!layer) return;
          if (typeof layer.setStyle === "function") {
            const old = {
              opacity: layer.options?.opacity,
              fillOpacity: layer.options?.fillOpacity
            };
            restoreItems.push({
              restore: () => layer.setStyle({
                opacity: old.opacity ?? 1,
                fillOpacity: old.fillOpacity ?? 0
              })
            });
            layer.setStyle({ opacity: 0, fillOpacity: 0 });
          }
          if (typeof layer.eachLayer === "function") {
            layer.eachLayer(child => {
              if (child && typeof child.setStyle === "function") {
                const old = { opacity: child.options?.opacity, fillOpacity: child.options?.fillOpacity };
                restoreItems.push({
                  restore: () => child.setStyle({ opacity: old.opacity ?? 1, fillOpacity: old.fillOpacity ?? 0 })
                });
                child.setStyle({ opacity: 0, fillOpacity: 0 });
              }
              const childEl = child && typeof child.getElement === "function" ? child.getElement() : null;
              if (childEl) {
                const oldVisibility = childEl.style.visibility || "";
                restoreItems.push({ restore: () => { childEl.style.visibility = oldVisibility; } });
                childEl.style.visibility = "hidden";
              }
            });
          }
          const el = typeof layer.getElement === "function" ? layer.getElement() : null;
          if (el) {
            const oldVisibility = el.style.visibility || "";
            restoreItems.push({ restore: () => { el.style.visibility = oldVisibility; } });
            el.style.visibility = "hidden";
          }
        });
      });
 
      return () => restoreItems.reverse().forEach(item => item.restore());
    }
 
    function mapPoint(lat, lng, crop) {
      const p = map.latLngToContainerPoint([lat, lng]);
      return { x: p.x - crop.x, y: p.y - crop.y };
    }
 
    function drawManualGridLines(ctx, crop) {
      const options = getGridLineOptions();
      const south = info.southLine - info.latStep;
      const north = info.northLine + info.latStep;
      const west = info.westLine - info.lngStep;
      const east = info.eastLine + info.lngStep;
 
      ctx.save();
      ctx.strokeStyle = options.color || "#888888";
      ctx.globalAlpha = Number.isFinite(options.opacity) ? options.opacity : 0.5;
      ctx.lineWidth = Number(options.weight || 1);
      ctx.lineCap = "butt";
      ctx.lineJoin = "miter";
 
      for (let lng = info.westLine; lng <= info.eastLine + info.lngStep / 1000; lng += info.lngStep) {
        const p1 = mapPoint(south, lng, crop);
        const p2 = mapPoint(north, lng, crop);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
 
      for (let lat = info.southLine; lat <= info.northLine + info.latStep / 1000; lat += info.latStep) {
        const p1 = mapPoint(lat, west, crop);
        const p2 = mapPoint(lat, east, crop);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
 
      ctx.restore();
    }
 
    function drawManualEdgeCells(ctx, crop) {
      function rectFromPoints(p1, p2) {
        const x = Math.min(p1.x, p2.x);
        const y = Math.min(p1.y, p2.y);
        const w = Math.abs(p2.x - p1.x);
        const h = Math.abs(p2.y - p1.y);
        return { x, y, w, h };
      }
 
      function drawCellByLatLng(lat1, lng1, lat2, lng2, text, blank) {
        const p1 = mapPoint(lat1, lng1, crop);
        const p2 = mapPoint(lat2, lng2, crop);
        const r = rectFromPoints(p1, p2);
        if (r.w <= 0 || r.h <= 0) return;
 
        ctx.save();
        ctx.fillStyle = "rgba(220, 38, 38, 0.92)";
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 1;
        ctx.strokeRect(r.x + 0.5, r.y + 0.5, Math.max(0, r.w - 1), Math.max(0, r.h - 1));
 
        if (!blank && text) {
          const labelText = String(text);
          const baseSize = Math.min(r.w * 0.52, r.h * 0.62);
          const adjustedSize = labelText.length >= 2 ? baseSize * 0.86 : baseSize;
          const fontSize = Math.max(8, Math.min(30, adjustedSize));
          ctx.font = `bold ${fontSize}px Arial, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.shadowColor = "rgba(0,0,0,0.45)";
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 1;
          ctx.shadowBlur = 2;
          ctx.fillStyle = "#ffffff";
          ctx.fillText(labelText, r.x + r.w / 2, r.y + r.h / 2);
        }
        ctx.restore();
      }
 
      const colCount = Math.round((info.eastLine - info.westLine) / info.lngStep);
      const rowCount = Math.round((info.northLine - info.southLine) / info.latStep);
 
      // 四隅
      drawCellByLatLng(info.northLine + info.latStep, info.westLine - info.lngStep, info.northLine, info.westLine, "", true);
      drawCellByLatLng(info.northLine + info.latStep, info.eastLine, info.northLine, info.eastLine + info.lngStep, "", true);
      drawCellByLatLng(info.southLine, info.westLine - info.lngStep, info.southLine - info.latStep, info.westLine, "", true);
      drawCellByLatLng(info.southLine, info.eastLine, info.southLine - info.latStep, info.eastLine + info.lngStep, "", true);
 
      // 上下アルファベット
      for (let i = 0; i < colCount; i++) {
        const lng1 = info.westLine + info.lngStep * i;
        const lng2 = info.westLine + info.lngStep * (i + 1);
        const label = getColumnName(i);
        drawCellByLatLng(info.northLine + info.latStep, lng1, info.northLine, lng2, label, false);
        drawCellByLatLng(info.southLine, lng1, info.southLine - info.latStep, lng2, label, false);
      }
 
      // 左右数字
      for (let i = 0; i < rowCount; i++) {
        const lat1 = info.northLine - info.latStep * i;
        const lat2 = info.northLine - info.latStep * (i + 1);
        const label = String(i + 1);
        drawCellByLatLng(lat1, info.westLine - info.lngStep, lat2, info.westLine, label, false);
        drawCellByLatLng(lat1, info.eastLine, lat2, info.eastLine + info.lngStep, label, false);
      }
    }
 
    function drawManualPins(ctx, crop) {
      if (!layerVisibility.pins) return;
      if (!Array.isArray(pins) || !pins.length) return;
 
      pins.forEach((pin, index) => {
        if (!pin || !pin.data || !isPinVisibleByLayer(pin.data)) return;
        const lat = Number(pin.data.lat);
        const lng = Number(pin.data.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
 
        const p = mapPoint(lat, lng, crop);
        const radius = 13;
        if (p.x < -radius || p.y < -radius || p.x > crop.width + radius || p.y > crop.height + radius) return;
 
        const normalizedType = normalizePinType(pin.data.type);
        const fill = pin.data.completed ? pinColors.completed : (pinColors[normalizedType] || pinColors.fire);
        const borderColor = getPinStatusBorderColor(pin.data);
        const number = String(index + 1);
        const fontSize = number.length >= 3 ? 9 : (number.length >= 2 ? 10 : 12);
 
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowBlur = 7;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.restore();
 
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 11.5, 0, Math.PI * 2);
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 3;
        ctx.stroke();
 
        ctx.font = `900 ${fontSize}px Arial, "Yu Gothic", "Meiryo", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 1;
        ctx.shadowBlur = 2;
        ctx.fillText(number, p.x, p.y + 0.5);
        ctx.restore();
      });
    }
 
    function getCanvasPoints(points, crop) {
      if (!Array.isArray(points)) return [];
      return points
        .map(point => {
          if (!point) return null;
          const lat = Number(point.lat);
          const lng = Number(point.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          return mapPoint(lat, lng, crop);
        })
        .filter(Boolean);
    }
 
    function applyCanvasLineStyle(ctx, meta = {}, fallbackColor = "#0066ff") {
      ctx.strokeStyle = meta.color || meta.lineColor || fallbackColor;
      ctx.lineWidth = Math.max(1, Number(meta.weight || 3));
      ctx.globalAlpha = Number.isFinite(Number(meta.opacity)) ? Number(meta.opacity) : 1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const style = meta.style || "solid";
      if (style === "dash") ctx.setLineDash([10, 8]);
      else if (style === "dot") ctx.setLineDash([2, 8]);
      else ctx.setLineDash([]);
    }
 
    function strokeCanvasPath(ctx, points, close = false) {
      if (!points || points.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      if (close) ctx.closePath();
      ctx.stroke();
    }
 
    function fillCanvasPath(ctx, points, meta = {}, fallbackColor = "#0066ff") {
      if (!points || points.length < 3) return;
      const fillMode = meta.fillMode || "none";
      const fillOpacity = meta.gridFill ? Number(meta.fillOpacity ?? 0.3) : (fillMode === "semi" ? 0.25 : Number(meta.fillOpacity ?? meta.opacity ?? 0));
      if (fillMode !== "semi" && fillOpacity <= 0) return;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, fillOpacity));
      ctx.fillStyle = meta.fillColor || meta.color || meta.lineColor || fallbackColor;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
 
    function metersToPixelsAtLat(meters, lat) {
      const zoom = map.getZoom();
      const metersPerPixel = 40075016.686 * Math.cos(lat * Math.PI / 180) / Math.pow(2, zoom + 8);
      if (!Number.isFinite(metersPerPixel) || metersPerPixel <= 0) return meters;
      return meters / metersPerPixel;
    }
 
    function drawCanvasArrowHead(ctx, start, end, color) {
      if (!start || !end) return;
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const size = 16;
      ctx.save();
      ctx.fillStyle = color || "#0066ff";
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(end.x - size * Math.cos(angle - Math.PI / 6), end.y - size * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(end.x - size * Math.cos(angle + Math.PI / 6), end.y - size * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
 
    function normalizeShapeLatLngs(latlngs) {
      if (!Array.isArray(latlngs)) return [];
      if (latlngs.length && Array.isArray(latlngs[0])) return normalizeShapeLatLngs(latlngs[0]);
      return latlngs;
    }
 
    function drawManualDrawings(ctx, crop) {
      const shapeList = typeof serializeDrawings === "function" ? serializeDrawings() : [];
      shapeList.forEach(shape => {
        if (!shape || !shape.meta) return;
        const meta = shape.meta;
        const type = meta.type || "polyline";
        const visibilityKey = {
          line: "drawingLine",
          polyline: "drawingPolyline",
          rectangle: "drawingRectangle",
          circle: "drawingCircle",
          arrow: "drawingArrow",
          freehand: "drawingFreehand"
        }[type] || "drawingPolyline";
        if (meta.gridFill ? layerVisibility.gridFill === false : (layerVisibility.drawings === false || layerVisibility[visibilityKey] === false)) return;
        ctx.save();
        applyCanvasLineStyle(ctx, meta, "#0066ff");
 
        if (meta.type === "circle" && shape.circleCenter && Number.isFinite(Number(shape.radius))) {
          const center = mapPoint(Number(shape.circleCenter.lat), Number(shape.circleCenter.lng), crop);
          const radiusPx = metersToPixelsAtLat(Number(shape.radius), Number(shape.circleCenter.lat));
          if (center.x + radiusPx < 0 || center.y + radiusPx < 0 || center.x - radiusPx > crop.width || center.y - radiusPx > crop.height) {
            ctx.restore();
            return;
          }
          if (meta.fillMode === "semi") {
            ctx.globalAlpha = 0.25;
            ctx.fillStyle = meta.color || "#0066ff";
            ctx.beginPath();
            ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
            ctx.fill();
            applyCanvasLineStyle(ctx, meta, "#0066ff");
          }
          ctx.beginPath();
          ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          return;
        }
 
        if (meta.type === "arrow" && shape.arrowStart && shape.arrowEnd) {
          const start = mapPoint(Number(shape.arrowStart.lat), Number(shape.arrowStart.lng), crop);
          const end = mapPoint(Number(shape.arrowEnd.lat), Number(shape.arrowEnd.lng), crop);
          strokeCanvasPath(ctx, [start, end], false);
          drawCanvasArrowHead(ctx, start, end, meta.color || "#0066ff");
          ctx.restore();
          return;
        }
 
        const latlngs = normalizeShapeLatLngs(shape.latlngs);
        const points = getCanvasPoints(latlngs, crop);
        if (points.length < 2) {
          ctx.restore();
          return;
        }
        const closed = meta.type === "polygon" || meta.type === "rectangle" || meta.fillMode === "semi";
        fillCanvasPath(ctx, points, meta, "#0066ff");
        applyCanvasLineStyle(ctx, meta, "#0066ff");
        strokeCanvasPath(ctx, points, closed);
        ctx.restore();
      });
    }
 
    function drawManualTracks(ctx, crop) {
      if (!layerVisibility.tracks) return;
      const trackList = typeof serializeTracks === "function" ? serializeTracks() : [];
      if (!Array.isArray(trackList) || !trackList.length) return;

      trackList.forEach(item => {
        if (!item || item.visible === false) return;
        const points = getCanvasPoints(item.points || [], crop);
        if (points.length < 2) return;

        ctx.save();
        ctx.strokeStyle = item.color || "#facc15";
        ctx.lineWidth = Math.max(1, Number(item.weight || 5));
        ctx.globalAlpha = Number.isFinite(Number(item.opacity)) ? Number(item.opacity) : 1;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.setLineDash([]);
        strokeCanvasPath(ctx, points, false);
        ctx.restore();
      });
    }
 
    function drawManualMeasurements(ctx, crop) {
      if (!layerVisibility.measurements) return;
      if (!Array.isArray(measurements) || !measurements.length) return;
      measurements.forEach((item, index) => {
        if (item.visible === false) return;
        const style = item.style || {};
        const points = getCanvasPoints(item.points || [], crop);
        if (points.length < 3) return;
 
        ctx.save();
        // 減算区域はLeafletと同じ偶奇塗りルールで描画する。
        // destination-outは背景地図まで消してしまうため使用しない。
        const subtractHoles = Array.isArray(item.subtractRings)
          ? item.subtractRings.map(ring => getCanvasPoints(ring, crop)).filter(ring => ring.length >= 3)
          : [];
        if (subtractHoles.length) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, Number(style.opacity ?? 0.35)));
          ctx.fillStyle = style.fillColor || style.lineColor || "#a855f7";
          ctx.beginPath();
          const appendRing = ring => {
            ctx.moveTo(ring[0].x, ring[0].y);
            for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
            ctx.closePath();
          };
          appendRing(points);
          subtractHoles.forEach(appendRing);
          ctx.fill("evenodd");
          ctx.restore();
        } else {
          fillCanvasPath(ctx, points, {
            fillColor: style.fillColor || style.lineColor || "#a855f7",
            fillOpacity: Number(style.opacity ?? 0.35)
          }, "#a855f7");
        }
        applyCanvasLineStyle(ctx, {
          lineColor: style.lineColor || "#7e22ce",
          weight: Number(style.weight || 3),
          opacity: 0.95,
          style: "solid"
        }, "#7e22ce");
        strokeCanvasPath(ctx, points, true);
        ctx.restore();
 
        const centerLatLng = getPolygonCenter(item.points || []);
        if (centerLatLng) {
          const p = mapPoint(centerLatLng.lat, centerLatLng.lng, crop);
          ctx.save();
          ctx.fillStyle = "#7e22ce";
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.font = "bold 13px Arial, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#ffffff";
          ctx.fillText(String(item.number || index + 1), p.x, p.y + 0.5);
          ctx.restore();
        }
      });
    }
 
    const crop = getCropRect();
    restoreOverlayGeometryState();
    if (!crop) return null;
 
    let restore = null;
    try {
      restore = hideGridForBaseCapture();
      await new Promise(resolve => setTimeout(resolve, 80));
 
      const fullCanvas = await html2canvas(target, {
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        scale: 1,
        logging: false,
        ignoreElements: element => element && element.classList && element.classList.contains("leaflet-control-attribution")
      });
 
      if (typeof restore === "function") restore();
      restore = null;
 
      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = crop.width;
      cropCanvas.height = crop.height;
      const ctx = cropCanvas.getContext("2d");
      if (!ctx) return null;
 
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, crop.width, crop.height);
      ctx.drawImage(fullCanvas, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
 
      // Build016: 編集図形・計測図形も、指揮本部モードの座標からCanvasへ直接焼き込む。
      drawManualDrawings(ctx, crop);
      drawManualMeasurements(ctx, crop);
      drawManualTracks(ctx, crop);
 
      // グリッド線と赤ラベルは、表示中の場合だけ完成画像へ焼き込む。
      if (layerVisibility.grid) {
        drawManualGridLines(ctx, crop);
        drawManualEdgeCells(ctx, crop);
      }
      drawManualPins(ctx, crop);
 
      return cropCanvas.toDataURL("image/png");
    } catch (error) {
      restoreOverlayGeometryState();
      if (typeof restore === "function") restore();
      console.warn("保存センター用のグリッド図PNGを作成できませんでした。", error);
      return null;
    }
  }
 
  async function captureCommandCenterPreviewImage() {
    // Version1.6.3 Build010
    // .glinkファイル保存用は、印刷・画像保存用の切り出し範囲ではなく、
    // 指揮本部モードで実際に表示している地図全体を確認できるプレビュー画像にする。
    if (typeof html2canvas !== "function") return null;
 
    const target = document.getElementById("mapContainer");
    if (!target || !map) return null;
 
    try {
      map.invalidateSize(false);
      drawGridLines();
      drawGridOverlay();
    } catch (error) {
      console.warn("指揮本部モード全体プレビューの更新に失敗しました。", error);
    }
 
    await new Promise(resolve => setTimeout(resolve, 250));
 
    try {
      const canvas = await html2canvas(target, {
        useCORS: true,
        allowTaint: false,
        backgroundColor: "#ffffff",
        scale: 1,
        logging: false,
        ignoreElements: element => element && element.classList && element.classList.contains("leaflet-control-attribution")
      });
      return canvas.toDataURL("image/png");
    } catch (error) {
      console.warn("保存センター用の指揮本部モード全体プレビューを作成できませんでした。", error);
      return null;
    }
  }
 
  function stripSaveCenterHeavyFields(data, options = {}) {
    const next = JSON.parse(JSON.stringify(data || {}));

    if (options.removeImages) {
      delete next.mapPreviewImage;
      delete next.commandCenterPreviewImage;
    }
    if (options.removeCommandCenterPreview) {
      delete next.commandCenterPreviewImage;
    }
    if (options.simplifyTracks && Array.isArray(next.tracks)) {
      // 保存センターを開くことを最優先にするため、極端に点数が多い軌跡は間引く。
      next.tracks = next.tracks.map(track => {
        const points = Array.isArray(track.points) ? track.points : [];
        if (points.length <= 1200) return track;
        const step = Math.ceil(points.length / 1200);
        const simplified = points.filter((_, index) => index % step === 0);
        const last = points[points.length - 1];
        if (last && simplified[simplified.length - 1] !== last) simplified.push(last);
        return { ...track, points: simplified, originalPointCount: points.length, simplifiedForSaveCenter: true };
      });
    }
    if (options.simplifyMeasurements && Array.isArray(next.measurements)) {
      next.measurements = next.measurements.map(item => {
        const points = Array.isArray(item.points) ? item.points : [];
        if (points.length <= 800) return item;
        const step = Math.ceil(points.length / 800);
        const simplified = points.filter((_, index) => index % step === 0);
        const last = points[points.length - 1];
        if (last && simplified[simplified.length - 1] !== last) simplified.push(last);
        return { ...item, points: simplified, originalPointCount: points.length, simplifiedForSaveCenter: true };
      });
    }

    return next;
  }

  function tryStoreSaveCenterData(data) {
    const attempts = [
      { label: "full", data },
      { label: "withoutCommandPreview", data: stripSaveCenterHeavyFields(data, { removeCommandCenterPreview: true }) },
      { label: "withoutImages", data: stripSaveCenterHeavyFields(data, { removeImages: true }) },
      { label: "withoutImagesSimplified", data: stripSaveCenterHeavyFields(data, { removeImages: true, simplifyTracks: true, simplifyMeasurements: true }) }
    ];

    let lastError = null;
    for (const attempt of attempts) {
      try {
        const json = JSON.stringify({
          ...attempt.data,
          saveCenterStorageMode: attempt.label
        });

        // localStorageの容量に当たる端末でも開けるよう、sessionStorageを優先する。
        sessionStorage.setItem("gLink_saveCenterData", json);
        try {
          localStorage.setItem("gLink_saveCenterData", json);
        } catch (localError) {
          console.warn("localStorageへの保存センター用データ保存を省略しました。", localError);
        }

        return { ok: true, json, mode: attempt.label, data: attempt.data };
      } catch (error) {
        lastError = error;
        console.warn(`保存センター用データ保存に失敗しました（${attempt.label}）。`, error);
        try { sessionStorage.removeItem("gLink_saveCenterData"); } catch (removeError) {}
      }
    }

    return { ok: false, error: lastError };
  }

  async function openSaveCenter() {
    cancelDrawMode();
    if (typeof setMeasureMode === "function") {
      setMeasureMode(false);
    }

    // Build018：保存センターは新しいタブで開く。
    // 指揮本部モード本体を再読み込みしないため、作業中の地図・ピン・活動履歴・計測状態をそのまま維持できる。
    // 注意：ポップアップブロックを避けるため、クリック直後に先に空タブを開いてからデータ作成を行う。
    const saveCenterWindow = window.open("about:blank", "_blank");
    if (!saveCenterWindow) {
      alert("保存センターの新しいタブを開けませんでした。ブラウザのポップアップブロックを許可してから再度お試しください。");
      return;
    }

    try {
      saveCenterWindow.document.write("<!doctype html><html><head><meta charset='utf-8'><title>保存センター準備中</title></head><body style='font-family:sans-serif;padding:24px;'>保存センターを準備しています...</body></html>");
      saveCenterWindow.document.close();
    } catch (error) {
      // 別タブの初期表示に失敗しても保存センター表示自体には影響しない。
    }

    try {
      const saveCenterData = buildGlinkData();

      // 写真系タイル・GPX・計測図形がある場合、プレビュー画像や全体プレビューで容量超過しやすいため、
      // 画像作成に失敗しても保存センター自体は必ず開けるようにする。
      try {
        const previewImage = await captureMapPreviewImage();
        if (previewImage) saveCenterData.mapPreviewImage = previewImage;
      } catch (previewError) {
        console.warn("保存センター用の地図プレビュー作成を省略しました。", previewError);
      }

      try {
        const commandCenterPreviewImage = await captureCommandCenterPreviewImage();
        if (commandCenterPreviewImage) saveCenterData.commandCenterPreviewImage = commandCenterPreviewImage;
      } catch (commandPreviewError) {
        console.warn("保存センター用の全体プレビュー作成を省略しました。", commandPreviewError);
      }

      const stored = tryStoreSaveCenterData(saveCenterData);
      if (!stored.ok) {
        throw stored.error || new Error("保存センター用データをブラウザへ保存できませんでした。");
      }

      // Build024.9: 保存センターは別タブで開くため、元タブの sessionStorage は共有されない。
      // そのため保存センター側の sessionStorage へ、クリック時点のデータを直接書き込む。
      // これにより古い localStorage が残っていても、保存センターが最新の指揮本部モードを保存できる。
      try {
        saveCenterWindow.sessionStorage.setItem("gLink_saveCenterData", stored.json);
        saveCenterWindow.sessionStorage.setItem("gLink_workingData", stored.json);
        saveCenterWindow.sessionStorage.setItem("gLink_returnBackupData", stored.json);
      } catch (targetSessionError) {
        console.warn("保存センター側sessionStorageへの直接書き込みを省略しました。", targetSessionError);
      }

      if (saveCenterData.session) {
        const sessionForSaveCenter = { ...saveCenterData.session };
        const normalizedBounds = normalizePlainBoundsForStartup(saveCenterData.session.bounds || saveCenterData.bounds);
        if (normalizedBounds) {
          sessionForSaveCenter.bounds = {
            _southWest: { ...normalizedBounds.southWest },
            _northEast: { ...normalizedBounds.northEast },
            southWest: { ...normalizedBounds.southWest },
            northEast: { ...normalizedBounds.northEast }
          };
        }
        try {
          sessionStorage.setItem("disasterSession", JSON.stringify(sessionForSaveCenter));
        } catch (sessionError) {
          console.warn("保存センター用セッション情報の保存を省略しました。", sessionError);
        }
      }

      saveCenterWindow.location.href = "save.html";
    } catch (error) {
      console.warn("保存センター用データの作成に失敗しました。", error);
      try { saveCenterWindow.close(); } catch (closeError) {}
      alert("保存センター用データの作成に失敗しました。画像・GPX・計測図形のデータ量が大きい可能性があります。");
    }
  }

 

  if (trackWeight) trackWeight.addEventListener("input", updateTrackStatus);
  if (trackColor) trackColor.addEventListener("input", () => {
    trackColorPresets.forEach(btn => btn.classList.toggle("active", btn.dataset.color === trackColor.value));
    updateTrackStatus();
  });
  trackColorPresets.forEach(btn => {
    btn.addEventListener("click", () => {
      const color = btn.dataset.color || "#facc15";
      if (trackColor) trackColor.value = color;
      trackColorPresets.forEach(item => item.classList.remove("active"));
      btn.classList.add("active");
      updateTrackStatus();
    });
  });
  if (applyGpxTrackBtn) applyGpxTrackBtn.addEventListener("click", applyGpxTrack);
  if (clearGpxTrackBtn) clearGpxTrackBtn.addEventListener("click", () => {
    if (!tracks.length || confirm("表示中の軌跡をすべて削除しますか？")) clearGpxTracks();
  });
  updateTrackStatus();

  function setupDirectProjectSaveButton() {
    // Build026.1: プロジェクト保存は保存センターの「.glink保存」に統一する。
    // 復元エンジンと saveGlinkFile 本体は保守用に残すが、画面上の直接保存ボタンは追加しない。
    return;
  }

  setupDirectProjectSaveButton();
  setupVehicleListEvents();

  toolButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.id === "openSaveCenterBtn") {
        openSaveCenter();
        return;
      }
      if (btn.dataset.panel) {
        openToolPanel(btn.dataset.panel);
      }
    });
  });
 
  closeToolPanel.addEventListener("click", closeToolPanelFunc);
 
  updateGridLineSettingControls();
  setupGridLineSettingEvents();
  setupSettingMenuEvents();
  if (reconfigureDisasterAreaBtn) reconfigureDisasterAreaBtn.addEventListener("click", startDisasterAreaReconfiguration);
  setupCoordinateSearchInputs();
  setupMeasureEvents();
  setupSharePanelEvents();
 
  map.on("mousemove", e => updateCursorInfo(e.latlng));
  map.on("mouseout", clearCursorInfo);
 
  if (session.bounds) {
    const normalizedStartupBounds = normalizePlainBoundsForStartup(session.bounds);
    if (normalizedStartupBounds) {
      const southWest = L.latLng(normalizedStartupBounds.southWest.lat, normalizedStartupBounds.southWest.lng);
      const northEast = L.latLng(normalizedStartupBounds.northEast.lat, normalizedStartupBounds.northEast.lng);
      fixedBounds = L.latLngBounds(southWest, northEast);
    }

    if (!fixedBounds) {
      console.warn("固定表示範囲を復元できなかったため、初期位置で表示します。", session.bounds);
      map.setView([35.6749, 139.7509], 13);
    } else {
 
    setTimeout(() => {
      map.invalidateSize();
 
      const info = getGridInfo();
 
      if (info) {
        displayBounds = L.latLngBounds(
          [info.southLine - info.latStep, info.westLine - info.lngStep],
          [info.northLine + info.latStep, info.eastLine + info.lngStep]
        );
      } else {
        displayBounds = fixedBounds;
      }
 
      map.fitBounds(displayBounds, { padding: [0, 0], animate: false });
 
      const initialZoom = map.getZoom();
      map.setMinZoom(initialZoom);
      map.setMaxZoom(18);
      map.setMaxBounds(displayBounds.pad(0.15));
      map.options.maxBoundsViscosity = 1.0;
 
      drawGridLines();
      drawGridOverlay();
    }, 100);
    }
  } else {
    map.setView([35.6749, 139.7509], 13);
  }
 
  function getColumnName(index) {
    let name = "";
    let n = index;
    while (n >= 0) {
      name = String.fromCharCode((n % 26) + 65) + name;
      n = Math.floor(n / 26) - 1;
    }
    return name;
  }
 
  function getColumnIndex(name) {
    let index = 0;
    for (let i = 0; i < name.length; i++) {
      index = index * 26 + (name.charCodeAt(i) - 64);
    }
    return index - 1;
  }
 
  function getGridInfo(gridSize=Number(session.gridSize || 0)) {
    if (!fixedBounds || !Number.isFinite(gridSize) || gridSize <= 0) return null;
 
    const meterPerLat = 111320;
    const baseLat = fixedBounds.getCenter().lat;
    const latStep = gridSize / meterPerLat;
    const lngStep = gridSize / (111320 * Math.cos(baseLat * Math.PI / 180));
 
    return {
      latStep,
      lngStep,
      westLine: Math.floor(fixedBounds.getWest() / lngStep) * lngStep,
      eastLine: Math.ceil(fixedBounds.getEast() / lngStep) * lngStep,
      southLine: Math.floor(fixedBounds.getSouth() / latStep) * latStep,
      northLine: Math.ceil(fixedBounds.getNorth() / latStep) * latStep
    };
  }
 
   function getGridNumber(latlng) {
    const info = getGridInfo();
    if (!info || !latlng) return "";
 
    const colCount = Math.round((info.eastLine - info.westLine) / info.lngStep);
    const rowCount = Math.round((info.northLine - info.southLine) / info.latStep);
    if (colCount <= 0 || rowCount <= 0) return "";
 
    // 表示されている赤いグリッド図の範囲を基準に判定する。
    // 従来の fixedBounds.contains() では、右端列・最下段行の一部が固定範囲外扱いとなり、
    // グリッド番号の自動表示・ピンへの自動反映が空欄になる場合があった。
    const epsilonLat = info.latStep * 1e-9;
    const epsilonLng = info.lngStep * 1e-9;
    const inLng = latlng.lng >= info.westLine - epsilonLng && latlng.lng <= info.eastLine + epsilonLng;
    const inLat = latlng.lat <= info.northLine + epsilonLat && latlng.lat >= info.southLine - epsilonLat;
    if (!inLng || !inLat) return "";
 
    let colIndex = Math.floor((latlng.lng - info.westLine) / info.lngStep);
    let rowIndex = Math.floor((info.northLine - latlng.lat) / info.latStep);
 
    // 東端線・南端線ちょうどに乗った場合は、ひとつ外側ではなく最後の列・行に丸める。
    colIndex = Math.min(Math.max(colIndex, 0), colCount - 1);
    rowIndex = Math.min(Math.max(rowIndex, 0), rowCount - 1);
 
    return getColumnName(colIndex) + "-" + (rowIndex + 1);
  }
 
  function setCoordinateDisplayLine(element, label, value) {
    if (!element) return;
    element.innerHTML = `<span class="coordLabelText">${label}：</span><span class="coordNumberText">${value || ""}</span>`;
  }
 
  function updateCursorInfo(latlng) {
    if (!latlng || !cursorLatDisplay || !cursorLngDisplay || !cursorGridDisplay) return;
 
    lastCursorLatLng = latlng;
    setCoordinateDisplayLine(cursorLatDisplay, "緯度", formatCoordinateValue(latlng.lat, "lat"));
    setCoordinateDisplayLine(cursorLngDisplay, "経度", formatCoordinateValue(latlng.lng, "lng"));
    cursorGridDisplay.textContent = getGridNumber(latlng) || "";
    if (cursorMgrsDisplay) {
      try { cursorMgrsDisplay.textContent = window.GLinkMGRS10.encode(latlng.lat, latlng.lng); }
      catch (_) { cursorMgrsDisplay.textContent = ""; }
    }
  }
 
  function clearCursorInfo() {
    lastCursorLatLng = null;
    setCoordinateDisplayLine(cursorLatDisplay, "緯度", "");
    setCoordinateDisplayLine(cursorLngDisplay, "経度", "");
    if (cursorGridDisplay) cursorGridDisplay.textContent = "";
    if (cursorMgrsDisplay) cursorMgrsDisplay.textContent = "";
  }
 
  const allowedFixedGridSizes = new Set([0, 5, 10, 50, 100, 200, 300, 500, 1000]);

  function formatFixedGridSize(size) {
    const value = Number(size || 0);
    return value > 0 ? `${value}m` : "なし";
  }

  function persistCurrentGridSize() {
    const payload = JSON.stringify(session);
    try {
      sessionStorage.setItem("disasterSession", payload);
      localStorage.setItem("disasterSession", payload);
      localStorage.setItem("glinkLastSessionSavedAt", new Date().toISOString());
    } catch (error) {
      console.warn("グリッド幅の保存に失敗しました。", error);
    }
  }

  function refreshGridDependentData() {
    pins.forEach(pin => {
      if (!pin || !pin.data || typeof pin.getLatLng !== "function") return;
      pin.data.gridNo = getGridNumber(pin.getLatLng());
      refreshPin(pin);
    });

    activityHistory.forEach(item => {
      if (!item) return;
      const linkedPin = findPinById(item.id);
      if (linkedPin && linkedPin.data) {
        item.gridNo = linkedPin.data.gridNo || "";
        item.lat = linkedPin.data.lat;
        item.lng = linkedPin.data.lng;
        return;
      }
      const lat = Number(item.lat);
      const lng = Number(item.lng);
      item.gridNo = Number.isFinite(lat) && Number.isFinite(lng) ? getGridNumber(L.latLng(lat, lng)) : "";
    });

    if (selectedPin && selectedPin.data && editPanel && editPanel.style.display !== "none") {
      gridNo.value = selectedPin.data.gridNo || "";
    }

    if (editingHistoryItem && historyEditPanel && historyEditPanel.style.display !== "none") {
      historyEditGridNo.value = editingHistoryItem.gridNo || "";
    }

    if (lastCursorLatLng) updateCursorInfo(lastCursorLatLng);
    else if (cursorGridDisplay) cursorGridDisplay.textContent = "";

    refreshAllMeasurementStats();
    renderActivityHistory();
  }

  function applyFixedGridSizeChange() {
    if (!fixedGridSizeSelect) return;
    const requested = Number(fixedGridSizeSelect.value);
    if (!allowedFixedGridSizes.has(requested)) {
      alert("選択したグリッド幅を確認できませんでした。");
      fixedGridSizeSelect.value = String(Number(session.gridSize || 0));
      return;
    }

    const current = Number(session.gridSize || 0);
    if (requested === current) return;

    const preservedCenter = map && map._loaded ? map.getCenter() : null;
    const preservedZoom = map && map._loaded ? map.getZoom() : null;

    const sources=getGridFillSources();
    let projected=[];
    if(sources.length){
      try { projected=projectGridFillSources(sources,requested); }
      catch(error){alert(error.message);fixedGridSizeSelect.value=String(current);return;}
      const message=requested===0
        ? "グリッドなしではマス着色を非表示にします。元の範囲は保持し、グリッド幅を再設定すると復元します。変更しますか？"
        : `変更後は${projected.length}マスに着色を引き継ぎます。\n元の着色範囲と面積が重なるマスを着色するため、着色表示が実際の指定範囲より広くなる場合があります。\n色が重なる場合は重複面積の大きい色、同面積なら後から着色した色を優先します。\n変更しますか？`;
      if(!window.confirm(message)){fixedGridSizeSelect.value=String(current);return;}
    }
    gridFillUndoData=null;gridFillUndoSources=null;
    endGridFillSelection();
    session.gridSize = requested;
    renderProjectedGridFill(projected);
    persistCurrentGridSize();
    drawGridLines();
    drawGridOverlay();
    refreshGridDependentData();
    applyLayerVisibility({ persist: false });

    if (preservedCenter && Number.isFinite(preservedZoom)) {
      map.setView(preservedCenter, preservedZoom, { animate: false });
    }

    if (gridLineStatusText) {
      const opacity = Math.round(Number(gridLineSettings.opacity || 0.5) * 100);
      gridLineStatusText.textContent = `幅 ${formatFixedGridSize(requested)}・色 ${gridLineSettings.color}・濃さ${opacity}%・太さ${gridLineSettings.weight}`;
    }
  }

  function loadGridLineSettings() {
    try {
      const saved = localStorage.getItem("fireGridLineSettings");
      if (!saved) return { ...defaultGridLineSettings };
 
      const parsed = JSON.parse(saved);
      const savedColor = String(parsed.color || "").toLowerCase();
      const redLikeColors = new Set(["#ff0000", "#f00", "#e60000", "red"]);
      const safeColor = redLikeColors.has(savedColor) ? defaultGridLineSettings.color : (parsed.color || defaultGridLineSettings.color);
      return {
        color: safeColor,
        opacity: Number.isFinite(Number(parsed.opacity)) ? Number(parsed.opacity) : defaultGridLineSettings.opacity,
        weight: Number.isFinite(Number(parsed.weight)) ? Number(parsed.weight) : defaultGridLineSettings.weight
      };
    } catch (e) {
      return { ...defaultGridLineSettings };
    }
  }
 
  function saveGridLineSettings() {
    localStorage.setItem("fireGridLineSettings", JSON.stringify(gridLineSettings));
  }
 
  function updateGridLineSettingControls() {
    if (!gridLineColor || !gridLineOpacity || !gridLineWeight) return;

    if (fixedGridSizeSelect) fixedGridSizeSelect.value = String(Number(session.gridSize || 0));
    gridLineColor.value = gridLineSettings.color;
    gridLineOpacity.value = Math.round(gridLineSettings.opacity * 100);
    gridLineOpacityValue.textContent = gridLineOpacity.value;
    gridLineWeight.value = gridLineSettings.weight;
    gridLineWeightValue.textContent = gridLineSettings.weight;
    gridLineStatusText.textContent = `幅 ${formatFixedGridSize(session.gridSize)}・色 ${gridLineSettings.color}・濃さ${gridLineOpacity.value}%・太さ${gridLineSettings.weight}`;
  }
 
  function getGridLineOptions() {
    return {
      color: gridLineSettings.color,
      weight: gridLineSettings.weight,
      opacity: gridLineSettings.opacity,
      interactive: false
    };
  }
 
  function applyGridLineSettings() {
    saveGridLineSettings();
    updateGridLineSettingControls();
    drawGridLines();
    drawGridOverlay();
  }
 
  function setupGridLineSettingEvents() {
    if (!gridLineColor || !gridLineOpacity || !gridLineWeight) return;

    if (fixedGridSizeSelect) fixedGridSizeSelect.value = String(Number(session.gridSize || 0));
    if (fixedGridSizeSelect) fixedGridSizeSelect.addEventListener("change", applyFixedGridSizeChange);

    gridLineColor.addEventListener("input", () => {
      gridLineSettings.color = gridLineColor.value;
      applyGridLineSettings();
    });
 
    gridLineOpacity.addEventListener("input", () => {
      gridLineSettings.opacity = Number(gridLineOpacity.value) / 100;
      applyGridLineSettings();
    });
 
    gridLineWeight.addEventListener("input", () => {
      gridLineSettings.weight = Number(gridLineWeight.value);
      applyGridLineSettings();
    });
 
    if (resetGridLineStyle) {
      resetGridLineStyle.addEventListener("click", () => {
        gridLineSettings = { ...defaultGridLineSettings };
        applyGridLineSettings();
      });
    }
  }
 
  function drawGridLines() {
    gridLayer.clearLayers();
    const info = getGridInfo();
    if (!info) return;
 
    const south = info.southLine - info.latStep;
    const north = info.northLine + info.latStep;
    const west = info.westLine - info.lngStep;
    const east = info.eastLine + info.lngStep;
    const gridLineOptions = getGridLineOptions();
 
    for (let lng = info.westLine; lng <= info.eastLine; lng += info.lngStep) {
      gridLayer.addLayer(L.polyline([[south, lng], [north, lng]], gridLineOptions));
    }
 
    for (let lat = info.southLine; lat <= info.northLine; lat += info.latStep) {
      gridLayer.addLayer(L.polyline([[lat, west], [lat, east]], gridLineOptions));
    }
  }
 
  function drawGridOverlay() {
    gridOverlay.innerHTML = "";
    const info = getGridInfo();
    if (!info) return;
 
    function point(lat, lng) {
      return map.latLngToLayerPoint([lat, lng]);
    }
 
    function addCell(x1, y1, x2, y2, text, isBlank) {
      const cell = document.createElement("div");
      cell.className = "edgeCell" + (isBlank ? " blank" : "");
      const width = Math.abs(x2 - x1);
      const height = Math.abs(y2 - y1);
      const labelText = text || "";
      const baseSize = Math.min(width * 0.52, height * 0.62);
      const adjustedSize = String(labelText).length >= 2 ? baseSize * 0.86 : baseSize;
      const fontSize = Math.max(8, Math.min(30, adjustedSize));
      cell.textContent = labelText;
      cell.style.left = Math.min(x1, x2) + "px";
      cell.style.top = Math.min(y1, y2) + "px";
      cell.style.width = width + "px";
      cell.style.height = height + "px";
      cell.style.fontSize = fontSize + "px";
      cell.style.lineHeight = "1";
      gridOverlay.appendChild(cell);
    }
 
    const colCount = Math.round((info.eastLine - info.westLine) / info.lngStep);
    const rowCount = Math.round((info.northLine - info.southLine) / info.latStep);
 
    addCell(point(info.northLine + info.latStep, info.westLine - info.lngStep).x, point(info.northLine + info.latStep, info.westLine - info.lngStep).y, point(info.northLine, info.westLine).x, point(info.northLine, info.westLine).y, "", true);
    addCell(point(info.northLine + info.latStep, info.eastLine).x, point(info.northLine + info.latStep, info.eastLine).y, point(info.northLine, info.eastLine + info.lngStep).x, point(info.northLine, info.eastLine + info.lngStep).y, "", true);
    addCell(point(info.southLine, info.westLine - info.lngStep).x, point(info.southLine, info.westLine - info.lngStep).y, point(info.southLine - info.latStep, info.westLine).x, point(info.southLine - info.latStep, info.westLine).y, "", true);
    addCell(point(info.southLine, info.eastLine).x, point(info.southLine, info.eastLine).y, point(info.southLine - info.latStep, info.eastLine + info.lngStep).x, point(info.southLine - info.latStep, info.eastLine + info.lngStep).y, "", true);
 
    for (let i = 0; i < colCount; i++) {
      const lng1 = info.westLine + info.lngStep * i;
      const lng2 = info.westLine + info.lngStep * (i + 1);
      const label = getColumnName(i);
      addCell(point(info.northLine + info.latStep, lng1).x, point(info.northLine + info.latStep, lng1).y, point(info.northLine, lng2).x, point(info.northLine, lng2).y, label, false);
      addCell(point(info.southLine, lng1).x, point(info.southLine, lng1).y, point(info.southLine - info.latStep, lng2).x, point(info.southLine - info.latStep, lng2).y, label, false);
    }
 
    for (let i = 0; i < rowCount; i++) {
      const lat1 = info.northLine - info.latStep * i;
      const lat2 = info.northLine - info.latStep * (i + 1);
      const label = String(i + 1);
      addCell(point(lat1, info.westLine - info.lngStep).x, point(lat1, info.westLine - info.lngStep).y, point(lat2, info.westLine).x, point(lat2, info.westLine).y, label, false);
      addCell(point(lat1, info.eastLine).x, point(lat1, info.eastLine).y, point(lat2, info.eastLine + info.lngStep).x, point(lat2, info.eastLine + info.lngStep).y, label, false);
    }
  }
 
  function dashArrayFromStyle(style) {
    if (style === "dash") return "10,8";
    if (style === "dot") return "2,8";
    return null;
  }
 
  function getLineOptions() {
    return {
      color: drawSettings.color,
      weight: drawSettings.weight,
      opacity: drawSettings.opacity,
      dashArray: dashArrayFromStyle(drawSettings.style)
    };
  }
 
  function getShapeOptions() {
    return {
      ...getLineOptions(),
      fill: drawSettings.fillMode === "semi",
      fillColor: drawSettings.color,
      fillOpacity: drawSettings.fillMode === "semi" ? 0.25 : 0
    };
  }
 
  function makeMeta(type) {
    return {
      id: Date.now() + "_" + Math.random().toString(16).slice(2),
      type,
      color: drawSettings.color,
      weight: drawSettings.weight,
      style: drawSettings.style,
      opacity: drawSettings.opacity,
      fillMode: drawSettings.fillMode
    };
  }
 
  function getCloseToleranceMeters() {
    const grid = Number(session.gridSize || 0);
    return Math.max(5, grid * 0.04);
  }
 
  function isClosedShape(points) {
    if (!points || points.length < 3) return false;
    return map.distance(points[0], points[points.length - 1]) <= getCloseToleranceMeters();
  }
 
  function cloneLatLng(latlng) {
    return L.latLng(latlng.lat, latlng.lng);
  }
 
  function cloneLatLngs(latlngs) {
    if (!Array.isArray(latlngs)) return latlngs;
    return latlngs.map(item => Array.isArray(item) ? cloneLatLngs(item) : cloneLatLng(item));
  }
 
  function offsetLatLng(latlng, dLat, dLng) {
    return L.latLng(latlng.lat + dLat, latlng.lng + dLng);
  }
 
  function offsetLatLngs(latlngs, dLat, dLng) {
    if (!Array.isArray(latlngs)) return latlngs;
    return latlngs.map(item => Array.isArray(item) ? offsetLatLngs(item, dLat, dLng) : offsetLatLng(item, dLat, dLng));
  }
 
  function getLayerCenter(layer) {
    if (!layer) return map.getCenter();
 
    if (layer._fireGridArrowLine && layer._fireGridArrowLine.getBounds) {
      return layer._fireGridArrowLine.getBounds().getCenter();
    }
 
    if (layer.getLatLng) {
      return layer.getLatLng();
    }
 
    if (layer.getBounds) {
      return layer.getBounds().getCenter();
    }
 
    if (layer.getLatLngs) {
      const temp = L.polyline(layer.getLatLngs());
      return temp.getBounds().getCenter();
    }
 
    return map.getCenter();
  }
 
  function cloneMeta(meta) {
    return {
      id: Date.now() + "_" + Math.random().toString(16).slice(2),
      type: meta.type,
      color: meta.color,
      weight: meta.weight,
      style: meta.style,
      opacity: meta.opacity,
      fillMode: meta.fillMode,
      ...(meta.gridFill ? {gridFill:{...meta.gridFill},fillOpacity:meta.fillOpacity} : {})
    };
  }
 
  function getShapeData(layer) {
    if (!layer || !layer._fireGridMeta) return null;
 
    const meta = cloneMeta(layer._fireGridMeta);
    const center = getLayerCenter(layer);
 
    if (meta.type === "circle" && layer.getLatLng) {
      return {
        meta,
        center: cloneLatLng(center),
        circleCenter: cloneLatLng(layer.getLatLng()),
        radius: layer.getRadius()
      };
    }
 
    if (meta.type === "arrow" && layer._fireGridArrowLine) {
      const latlngs = layer._fireGridArrowLine.getLatLngs();
      return {
        meta,
        center: cloneLatLng(center),
        arrowStart: cloneLatLng(latlngs[0]),
        arrowEnd: cloneLatLng(latlngs[1])
      };
    }
 
    if (layer.getLatLngs) {
      return {
        meta,
        center: cloneLatLng(center),
        latlngs: cloneLatLngs(layer.getLatLngs())
      };
    }
 
    return null;
  }
 
  function getPastedMeta(originalMeta) {
    const meta = cloneMeta(originalMeta);
    meta.id = Date.now() + "_" + Math.random().toString(16).slice(2);
    return meta;
  }
 
  function styleOptionsFromMeta(meta) {
    return {
      color: meta.color,
      weight: meta.weight,
      opacity: meta.opacity,
      dashArray: dashArrayFromStyle(meta.style),
      fill: meta.fillMode === "semi",
      fillColor: meta.color,
      fillOpacity: meta.gridFill ? Math.max(0, Math.min(1, Number(meta.fillOpacity ?? 0.3))) : (meta.fillMode === "semi" ? 0.25 : 0)
    };
  }
 
  function createShapeFromData(data, targetLatLng = null, duplicateOffset = false) {
    if (!data || !data.meta) return null;
 
    const meta = getPastedMeta(data.meta);
    let dLat = 0;
    let dLng = 0;
 
    if (targetLatLng && data.center) {
      dLat = targetLatLng.lat - data.center.lat;
      dLng = targetLatLng.lng - data.center.lng;
    } else if (duplicateOffset) {
      const center = data.center || map.getCenter();
      const p1 = map.latLngToLayerPoint(center);
      const p2 = L.point(p1.x + 36, p1.y + 36);
      const moved = map.layerPointToLatLng(p2);
      dLat = moved.lat - center.lat;
      dLng = moved.lng - center.lng;
    }
 
    let layer = null;
 
    if (meta.type === "circle") {
      const center = offsetLatLng(data.circleCenter, dLat, dLng);
      layer = L.circle(center, {
        ...styleOptionsFromMeta(meta),
        radius: data.radius
      });
      finishDrawingLayer(layer, meta);
      return layer;
    }
 
    if (meta.type === "arrow") {
      const start = offsetLatLng(data.arrowStart, dLat, dLng);
      const end = offsetLatLng(data.arrowEnd, dLat, dLng);
      const angle = getBearingDegrees(start, end);
      const line = L.polyline([start, end], styleOptionsFromMeta(meta));
      const arrowHead = createArrowHead(end, angle, meta.color);
      const group = L.layerGroup([line, arrowHead]);
 
      group._fireGridMeta = meta;
      group._fireGridArrowLine = line;
      group._fireGridArrowHead = arrowHead;
      group._fireGridArrowAngle = angle;
 
      attachShapeEvents(group, meta, group);
      attachShapeEvents(line, meta, group);
      attachShapeEvents(arrowHead, meta, group);
 
      drawingLayer.addLayer(group);
      drawings.push({ id: meta.id, layer: group, meta });
      applyDrawingLayerFilter();
      return group;
    }
 
    const latlngs = offsetLatLngs(data.latlngs, dLat, dLng);
 
    if (meta.type === "polygon" || meta.type === "rectangle") {
      layer = L.polygon(latlngs, styleOptionsFromMeta(meta));
    } else {
      layer = L.polyline(latlngs, styleOptionsFromMeta(meta));
    }
 
    finishDrawingLayer(layer, meta);
    return layer;
  }
 

  function cloneShapeGeometry(layer) {
    if (!layer || !layer._fireGridMeta) return null;
    const type = layer._fireGridMeta.type;
    if (type === "circle" && layer.getLatLng) {
      return { type, center: cloneLatLng(layer.getLatLng()), radius: layer.getRadius() };
    }
    if (type === "arrow" && layer._fireGridArrowLine) {
      const pts = layer._fireGridArrowLine.getLatLngs();
      return { type, start: cloneLatLng(pts[0]), end: cloneLatLng(pts[1]) };
    }
    if (layer.getLatLngs) return { type, latlngs: cloneLatLngs(layer.getLatLngs()) };
    return null;
  }

  function restoreShapeGeometry(layer, geometry) {
    if (!layer || !geometry) return;
    if (geometry.type === "circle") {
      layer.setLatLng(geometry.center);
      layer.setRadius(geometry.radius);
      return;
    }
    if (geometry.type === "arrow" && layer._fireGridArrowLine) {
      updateArrowGeometry(layer, geometry.start, geometry.end);
      return;
    }
    if (layer.setLatLngs && geometry.latlngs) layer.setLatLngs(cloneLatLngs(geometry.latlngs));
  }

  function updateArrowGeometry(layer, start, end) {
    if (!layer || !layer._fireGridArrowLine) return;
    const meta = layer._fireGridMeta;
    layer._fireGridArrowLine.setLatLngs([start, end]);
    const angle = getBearingDegrees(start, end);
    layer._fireGridArrowAngle = angle;
    if (layer._fireGridArrowHead) layer.removeLayer(layer._fireGridArrowHead);
    const newHead = createArrowHead(end, angle, meta.color);
    layer._fireGridArrowHead = newHead;
    layer.addLayer(newHead);
    attachShapeEvents(newHead, meta, layer);
  }

  function firstShapeRing(layer) {
    if (!layer || !layer.getLatLngs) return [];
    const raw = layer.getLatLngs();
    if (!Array.isArray(raw)) return [];
    if (raw.length && Array.isArray(raw[0])) return raw[0].map(cloneLatLng);
    return raw.map(cloneLatLng);
  }

  function makeShapeHandle(latlng, onDrag) {
    const icon = L.divIcon({ className: "", html: '<div class="shape-resize-handle"></div>', iconSize: [14,14], iconAnchor: [7,7] });
    const marker = L.marker(latlng, { icon, draggable: true, keyboard: false, zIndexOffset: 1200 }).addTo(map);
    marker.on("dragstart", () => { map.dragging.disable(); window.fireGridSuppressNextClick = true; });
    marker.on("drag", e => onDrag(e.target.getLatLng()));
    marker.on("dragend", () => { map.dragging.enable(); refreshShapeGeometryHandles(); setTimeout(() => { window.fireGridSuppressNextClick = false; }, 250); });
    return marker;
  }

  function clearShapeGeometryHandles() {
    if (!shapeGeometryEditState) return;
    (shapeGeometryEditState.handles || []).forEach(h => { if (map.hasLayer(h)) map.removeLayer(h); });
    shapeGeometryEditState.handles = [];
  }

  function refreshShapeGeometryHandles() {
    if (!shapeGeometryEditState || !shapeGeometryEditState.layer) return;
    clearShapeGeometryHandles();
    const layer = shapeGeometryEditState.layer;
    const meta = layer._fireGridMeta || {};
    const handles = shapeGeometryEditState.handles;

    if (meta.type === "circle" && layer.getLatLng && layer.getBounds) {
      const center = layer.getLatLng();
      const handlePoint = L.latLng(center.lat, layer.getBounds().getEast());
      handles.push(makeShapeHandle(handlePoint, ll => layer.setRadius(Math.max(1, map.distance(center, ll)))));
      return;
    }

    if (meta.type === "arrow" && layer._fireGridArrowLine) {
      const pts = layer._fireGridArrowLine.getLatLngs().map(cloneLatLng);
      handles.push(makeShapeHandle(pts[0], ll => updateArrowGeometry(layer, ll, layer._fireGridArrowLine.getLatLngs()[1])));
      handles.push(makeShapeHandle(pts[1], ll => updateArrowGeometry(layer, layer._fireGridArrowLine.getLatLngs()[0], ll)));
      return;
    }

    const pts = firstShapeRing(layer);
    if (!pts.length) return;
    pts.forEach((pt, index) => {
      handles.push(makeShapeHandle(pt, ll => {
        const current = firstShapeRing(layer);
        if (meta.type === "rectangle" && current.length >= 4) {
          const opposite = current[(index + 2) % 4];
          layer.setBounds(L.latLngBounds(opposite, ll));
        } else {
          current[index] = ll;
          layer.setLatLngs(current);
        }
      }));
    });
  }

  function startShapeGeometryEditing() {
    if (!selectedShape || !selectedShape._fireGridMeta) return;
    const type = selectedShape._fireGridMeta.type;
    if (type === "freehand") return;
    if (shapeGeometryEditState) cancelShapeGeometryEditing(false);
    shapeGeometryEditState = { layer: selectedShape, original: cloneShapeGeometry(selectedShape), handles: [] };
    if (shapeGeometryEditActions) shapeGeometryEditActions.style.display = "block";
    refreshShapeGeometryHandles();
  }

  function finishShapeGeometryEditing(save, reopen = true) {
    if (!shapeGeometryEditState) return;
    const state = shapeGeometryEditState;
    clearShapeGeometryHandles();
    if (!save) restoreShapeGeometry(state.layer, state.original);
    shapeGeometryEditState = null;
    if (shapeGeometryEditActions) shapeGeometryEditActions.style.display = "none";
    if (state.layer && reopen) selectShape(state.layer);
  }

  function cancelShapeGeometryEditing(reopen = true) { finishShapeGeometryEditing(false, reopen); }

  function copySelectedShape() {
    if (shapeGeometryEditState) cancelShapeGeometryEditing(false);
    if (!selectedShape) {
      alert("コピーする図形を右クリックで選択してください。");
      return;
    }
 
    copiedShapeData = getShapeData(selectedShape);
    pasteMode = !!copiedShapeData;
    shapeEditPanel.style.display = "none";
    clearSelectedShapeStyle();
 
    if (pasteMode) {
      drawStatusText.textContent = "図形をコピーしました。貼り付けたい位置を地図上でクリックしてください。";
    }
  }
 
  function duplicateSelectedShape() {
    if (!selectedShape) return;
 
    const data = getShapeData(selectedShape);
    const newLayer = createShapeFromData(data, null, true);
 
    if (newLayer) {
      shapeEditPanel.style.display = "none";
      selectShape(newLayer);
    }
  }
 
  function pasteCopiedShape(latlng = null) {
    if (!copiedShapeData) return false;
 
    const newLayer = createShapeFromData(copiedShapeData, latlng, !latlng);
 
    if (newLayer) {
      pasteMode = false;
      selectShape(newLayer);
      updateDrawStatus();
      return true;
    }
 
    return false;
  }
 
  function moveLayerByDelta(layer, dLat, dLng) {
    if (!layer) return;
 
    if (layer._fireGridArrowLine && layer._fireGridArrowHead) {
      const latlngs = offsetLatLngs(layer._fireGridArrowLine.getLatLngs(), dLat, dLng);
      layer._fireGridArrowLine.setLatLngs(latlngs);
      layer._fireGridArrowHead.setLatLng(offsetLatLng(layer._fireGridArrowHead.getLatLng(), dLat, dLng));
      return;
    }
 
    if (layer instanceof L.Circle && layer.getLatLng) {
      layer.setLatLng(offsetLatLng(layer.getLatLng(), dLat, dLng));
      return;
    }
 
    if (layer.setLatLngs && layer.getLatLngs) {
      layer.setLatLngs(offsetLatLngs(layer.getLatLngs(), dLat, dLng));
    }
  }
 
  function startShapeDrag(layer, e) {
    if (shapeGeometryEditState) return;
    if (drawSettings.type !== "none") return;
 
    const originalEvent = e.originalEvent;
    if (originalEvent && originalEvent.button !== 0) return;
 
    if (originalEvent) {
      originalEvent.preventDefault();
      originalEvent.stopPropagation();
      if (originalEvent.stopImmediatePropagation) {
        originalEvent.stopImmediatePropagation();
      }
    }
 
    window.fireGridSuppressNextClick = true;
 
    const startLatLng = originalEvent
      ? map.mouseEventToLatLng(originalEvent)
      : e.latlng;
 
    dragShapeState = {
      layer,
      lastLatLng: startLatLng,
      moved: false,
      suppressNextMapClick: true
    };
 
    map.dragging.disable();
 
    const mapEl = map.getContainer();
    if (mapEl) {
      mapEl.classList.add("shape-dragging");
    }
 
    document.addEventListener("mousemove", handleDocumentShapeDrag, true);
    document.addEventListener("mouseup", handleDocumentShapeDragEnd, true);
  }
 
  function handleDocumentShapeDrag(event) {
    if (!dragShapeState) return;
 
    if (event) {
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) {
        event.stopImmediatePropagation();
      }
    }
 
    const latlng = map.mouseEventToLatLng(event);
    updateShapeDrag(latlng);
  }
 
  function handleDocumentShapeDragEnd(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) {
        event.stopImmediatePropagation();
      }
    }
 
    finishShapeDrag();
  }
 
  function updateShapeDrag(latlng) {
    if (!dragShapeState) return;
 
    const last = dragShapeState.lastLatLng;
    const dLat = latlng.lat - last.lat;
    const dLng = latlng.lng - last.lng;
 
    moveLayerByDelta(dragShapeState.layer, dLat, dLng);
 
    dragShapeState.lastLatLng = latlng;
    dragShapeState.moved = true;
  }
 
  function finishShapeDrag() {
    document.removeEventListener("mousemove", handleDocumentShapeDrag, true);
    document.removeEventListener("mouseup", handleDocumentShapeDragEnd, true);
 
    if (!dragShapeState) return;
 
    const layer = dragShapeState.layer;
    const wasMoved = dragShapeState.moved;
 
    dragShapeState = null;
    map.dragging.enable();
 
    const mapEl = map.getContainer();
    if (mapEl) {
      mapEl.classList.remove("shape-dragging");
      mapEl.classList.remove("shape-hover");
    }
 
    if (layer) {
      selectShape(layer);
    }
 
    window.fireGridSuppressNextClick = true;
    setTimeout(() => {
      window.fireGridSuppressNextClick = false;
    }, wasMoved ? 350 : 250);
  }
 
  function applyStyleToLayer(layer, meta) {
    const styleOptions = {
      color: meta.color,
      weight: meta.weight,
      opacity: meta.opacity,
      dashArray: dashArrayFromStyle(meta.style),
      fill: meta.fillMode === "semi",
      fillColor: meta.color,
      fillOpacity: meta.gridFill ? Math.max(0, Math.min(1, Number(meta.fillOpacity ?? 0.3))) : (meta.fillMode === "semi" ? 0.25 : 0)
    };
 
    if (layer.setStyle) {
      layer.setStyle(styleOptions);
    }
 
    if (layer._fireGridArrowLine && layer._fireGridArrowLine.setStyle) {
      layer._fireGridArrowLine.setStyle(styleOptions);
    }
 
    if (layer._fireGridArrowHead) {
      const latlng = layer._fireGridArrowHead.getLatLng();
      const angle = layer._fireGridArrowAngle || 0;
      layer.removeLayer(layer._fireGridArrowHead);
      const newHead = createArrowHead(latlng, angle, meta.color);
      layer._fireGridArrowHead = newHead;
      layer.addLayer(newHead);
      attachShapeEvents(newHead, meta, layer);
    }
  }
 
  function clearSelectedShapeStyle() {
    if (!selectedShape) return;
    const meta = selectedShape._fireGridMeta;
    if (meta) applyStyleToLayer(selectedShape, meta);
    selectedShape = null;
  }
 
  function selectShape(layer) {
    if (shapeGeometryEditState && shapeGeometryEditState.layer !== layer) cancelShapeGeometryEditing(false);
    if (measureEditPanel) measureEditPanel.style.display = "none";
    clearSelectedMeasurementStyle();
    clearSelectedShapeStyle();
    selectedShape = layer;
    const meta = layer._fireGridMeta;
    if (!meta) return;
 
    if (layer.setStyle) {
      layer.setStyle({
        color: "#2563eb",
        weight: Math.max((meta.weight || 4) + 3, 6),
        opacity: 1
      });
    }
 
    if (layer._fireGridArrowLine && layer._fireGridArrowLine.setStyle) {
      layer._fireGridArrowLine.setStyle({
        color: "#2563eb",
        weight: Math.max((meta.weight || 4) + 3, 6),
        opacity: 1
      });
    }
 
    shapeEditColor.value = meta.color;
    shapeEditWeight.value = meta.weight;
    shapeEditWeightValue.textContent = meta.weight;
    shapeEditStyle.value = meta.style;
    shapeEditOpacity.value = Math.round(meta.opacity * 100);
    shapeEditOpacityValue.textContent = Math.round(meta.opacity * 100);
    shapeEditFillMode.value = meta.fillMode;
 
    shapeEditPanel.style.display = "block";
    // Build1126: 図形を選択した時点で形状編集ハンドルを自動表示
    if (meta.type !== "freehand" && !shapeGeometryEditState) startShapeGeometryEditing();
  }
 
  function attachShapeEvents(layer, meta, targetLayer = layer) {
    layer.off("click");
    layer.off("mousedown");
    layer.off("mouseover");
    layer.off("mouseout");
    layer.off("contextmenu");
 
    layer.on("mouseover", () => {
      const mapEl = map.getContainer();
      if (mapEl) {
        mapEl.classList.add("shape-hover");
      }
    });
 
    layer.on("mouseout", () => {
      const mapEl = map.getContainer();
      if (mapEl) {
        mapEl.classList.remove("shape-hover");
      }
    });
 
    layer.on("click", (e) => {
      if (e.originalEvent) {
        e.originalEvent.preventDefault();
        e.originalEvent.stopPropagation();
        if (e.originalEvent.stopImmediatePropagation) {
          e.originalEvent.stopImmediatePropagation();
        }
      }
 
      window.fireGridSuppressNextClick = true;
      setTimeout(() => {
        window.fireGridSuppressNextClick = false;
      }, 250);
    });
 
    layer.on("mousedown", (e) => {
      if (e.originalEvent) {
        e.originalEvent.preventDefault();
        e.originalEvent.stopPropagation();
        if (e.originalEvent.stopImmediatePropagation) {
          e.originalEvent.stopImmediatePropagation();
        }
      }
 
      window.fireGridSuppressNextClick = true;
      startShapeDrag(targetLayer, e);
    });
 
    layer.on("contextmenu", (e) => {
      if (e.originalEvent) {
        e.originalEvent.preventDefault();
        e.originalEvent.stopPropagation();
        if (e.originalEvent.stopImmediatePropagation) {
          e.originalEvent.stopImmediatePropagation();
        }
      }
 
      window.fireGridSuppressNextClick = true;
      selectShape(targetLayer);
    });
  }
  
   function finishDrawingLayer(layer, meta) {
    layer._fireGridMeta = meta;
    applyStyleToLayer(layer, meta);
    if (!meta.gridFill) attachShapeEvents(layer, meta, layer);
    else { layer.options.interactive = false; layer.on("add", () => layer.getElement()?.setAttribute("pointer-events", "none")); }
    drawingLayer.addLayer(layer);
    drawings.push({ id: meta.id, layer, meta });
    applyDrawingLayerFilter();
  }
 
  function resetDrawingState() {
    lineStartPoint = null;
    polylinePoints = [];
    shapeStartPoint = null;
    freehandDrawing = false;
    freehandPoints = [];
 
    if (polylineClickTimer) {
      clearTimeout(polylineClickTimer);
      polylineClickTimer = null;
    }
 
    if (linePreview) {
      map.removeLayer(linePreview);
      linePreview = null;
    }
 
    if (polylinePreview) {
      map.removeLayer(polylinePreview);
      polylinePreview = null;
    }
 
    if (shapePreview) {
      map.removeLayer(shapePreview);
      shapePreview = null;
    }
 
    if (freehandLine) {
      map.removeLayer(freehandLine);
      freehandLine = null;
    }
 
    map.dragging.enable();
  }
 
  function getDistanceMeters(a, b) {
    return map.distance(a, b);
  }
 
  function formatNumber(value, digits = 0) {
    const num = Number(value) || 0;
    return num.toLocaleString("ja-JP", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  }
 
  function getMeasureStyleOptions(target = null) {
    const style = target?.style || target || {};
    return {
      color: style.lineColor || measureSettings.lineColor,
      weight: Number(style.weight || measureSettings.weight),
      opacity: 1,
      fill: true,
      fillColor: style.fillColor || measureSettings.fillColor,
      fillOpacity: Number(style.opacity ?? measureSettings.opacity),
      interactive: true
    };
  }
 
  function getMeasureStyleSnapshot() {
    return {
      lineColor: measureSettings.lineColor,
      fillColor: measureSettings.fillColor,
      opacity: measureSettings.opacity,
      weight: measureSettings.weight
    };
  }
 
  function getMeasurementDisplayName(item) {
    const name = (item?.name || "").trim();
    return name || "名称未設定";
  }
 
  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
 
  function escapeAttr(value) {
    return escapeHtml(value).replace(/`/g, "&#96;");
  }

  const ATTACHMENT_ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
  const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;

  function getImageDataUrlByteLength(dataUrl) {
    const commaIndex = dataUrl.indexOf(",");
    if (commaIndex < 0) return Number.POSITIVE_INFINITY;
    const base64 = dataUrl.slice(commaIndex + 1).replace(/\s/g, "");
    if (!base64 || !/^[a-z0-9+/]*={0,2}$/i.test(base64)) return Number.POSITIVE_INFINITY;
    const padding = base64.endsWith("==") ? 2 : (base64.endsWith("=") ? 1 : 0);
    return Math.floor(base64.length * 3 / 4) - padding;
  }

  function getSafeImageDataUrl(value) {
    const dataUrl = String(value || "").trim();
    if (!dataUrl) return "";
    const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=\s]+)$/i);
    if (!match) return "";
    if (!ATTACHMENT_ALLOWED_MIME_TYPES.has(match[1].toLowerCase())) return "";
    return getImageDataUrlByteLength(dataUrl) <= ATTACHMENT_MAX_BYTES ? dataUrl : "";
  }
 
  function applyMeasurementStyle(item) {
    if (!item || !item.layer) return;
    item.layer.setStyle(getMeasureStyleOptions(item));
  }
 
  function updateMeasureStatus() {
    if (!measureStatusText) return;
    const typeLabel = {
      none: "未選択",
      polyline: "折れ線（面積）",
      freehand: "フリーハンド（面積）",
      distance: "直線距離（2点間）"
    }[measureSettings.type] || "未選択";
 
    measureStatusText.textContent = measureSettings.active
      ? `${typeLabel}・線${measureSettings.lineColor}・塗り${measureSettings.fillColor}・透明度${Math.round(measureSettings.opacity * 100)}%・太さ${measureSettings.weight}`
      : "計測モード停止中";
  }
 
  function setMeasureMode(active) {
    measureSettings.active = active;
 
    if (measureModeBtn) measureModeBtn.classList.toggle("active", active);
 
    if (active) {
      cancelDrawMode();
      drawSettings.type = "none";
      drawType.value = "none";
      shapeEditPanel.style.display = "none";
      if (measureSettings.type === "polyline") map.doubleClickZoom.disable();
    } else {
      resetMeasureDrawingState();
      resetDistanceStart();
      measureSettings.type = "none";
      if (measureDrawType) measureDrawType.value = "none";
      map.doubleClickZoom.enable();
      map.dragging.enable();
    }
 
    updateMeasureStatus();
  }
 
  function resetMeasureDrawingState() {
    measurePolylinePoints = [];
    measureFreehandDrawing = false;
    measureFreehandPoints = [];
 
    if (measurePolylineClickTimer) {
      clearTimeout(measurePolylineClickTimer);
      measurePolylineClickTimer = null;
    }
 
    if (measurePolylinePreview) {
      map.removeLayer(measurePolylinePreview);
      measurePolylinePreview = null;
    }
 
    if (measureFreehandLine) {
      map.removeLayer(measureFreehandLine);
      measureFreehandLine = null;
    }
  }
 
  function normalizePolygonPoints(points) {
    if (!points || points.length < 3) return [];
    const cleaned = points.filter(Boolean);
    if (cleaned.length < 3) return [];
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (first.lat !== last.lat || first.lng !== last.lng) {
      cleaned.push(first);
    }
    return cleaned;
  }
 
  function calculatePolygonAreaM2(points) {
    const latlngs = normalizePolygonPoints(points);
    if (latlngs.length < 4) return 0;
 
    const refLat = latlngs.reduce((sum, pnt) => sum + pnt.lat, 0) / latlngs.length;
    const meterPerLat = 111320;
    const meterPerLng = 111320 * Math.cos(refLat * Math.PI / 180);
 
    let area = 0;
    for (let i = 0; i < latlngs.length - 1; i++) {
      const x1 = latlngs[i].lng * meterPerLng;
      const y1 = latlngs[i].lat * meterPerLat;
      const x2 = latlngs[i + 1].lng * meterPerLng;
      const y2 = latlngs[i + 1].lat * meterPerLat;
      area += x1 * y2 - x2 * y1;
    }
 
    return Math.abs(area / 2);
  }
 
  function pointInPolygon(latlng, polygonPoints) {
    const pts = normalizePolygonPoints(polygonPoints);
    if (pts.length < 4) return false;
 
    const x = latlng.lng;
    const y = latlng.lat;
    let inside = false;
 
    for (let i = 0, j = pts.length - 2; i < pts.length - 1; j = i++) {
      const xi = pts[i].lng;
      const yi = pts[i].lat;
      const xj = pts[j].lng;
      const yj = pts[j].lat;
 
      const intersect = ((yi > y) !== (yj > y)) &&
        (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
 
    return inside;
  }
 
  function orientation(a, b, c) {
    const value = (b.lng - a.lng) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lng - a.lng);
    if (Math.abs(value) < 1e-12) return 0;
    return value > 0 ? 1 : 2;
  }
 
  function onSegment(a, b, c) {
    return b.lng <= Math.max(a.lng, c.lng) + 1e-12 &&
      b.lng + 1e-12 >= Math.min(a.lng, c.lng) &&
      b.lat <= Math.max(a.lat, c.lat) + 1e-12 &&
      b.lat + 1e-12 >= Math.min(a.lat, c.lat);
  }
 
  function segmentsIntersect(p1, q1, p2, q2) {
    const o1 = orientation(p1, q1, p2);
    const o2 = orientation(p1, q1, q2);
    const o3 = orientation(p2, q2, p1);
    const o4 = orientation(p2, q2, q1);
 
    if (o1 !== o2 && o3 !== o4) return true;
    if (o1 === 0 && onSegment(p1, p2, q1)) return true;
    if (o2 === 0 && onSegment(p1, q2, q1)) return true;
    if (o3 === 0 && onSegment(p2, p1, q2)) return true;
    if (o4 === 0 && onSegment(p2, q1, q2)) return true;
    return false;
  }
 
  function polygonIntersectsCell(polygonPoints, cellCorners) {
    const pts = normalizePolygonPoints(polygonPoints);
    if (pts.length < 4) return false;
 
    const center = L.latLng(
      (cellCorners[0].lat + cellCorners[2].lat) / 2,
      (cellCorners[0].lng + cellCorners[2].lng) / 2
    );
 
    if (pointInPolygon(center, pts)) return true;
    if (cellCorners.some(corner => pointInPolygon(corner, pts))) return true;
    if (pts.slice(0, -1).some(pnt =>
      pnt.lat <= Math.max(cellCorners[0].lat, cellCorners[2].lat) &&
      pnt.lat >= Math.min(cellCorners[0].lat, cellCorners[2].lat) &&
      pnt.lng >= Math.min(cellCorners[0].lng, cellCorners[2].lng) &&
      pnt.lng <= Math.max(cellCorners[0].lng, cellCorners[2].lng)
    )) return true;
 
    const cellEdges = [
      [cellCorners[0], cellCorners[1]],
      [cellCorners[1], cellCorners[2]],
      [cellCorners[2], cellCorners[3]],
      [cellCorners[3], cellCorners[0]]
    ];
 
    for (let i = 0; i < pts.length - 1; i++) {
      for (const edge of cellEdges) {
        if (segmentsIntersect(pts[i], pts[i + 1], edge[0], edge[1])) return true;
      }
    }
 
    return false;
  }
 
  function calculateGridRange(points) {
    const info = getGridInfo();
    if (!info || !points || points.length < 3) {
      return { cells: [], gridCount: 0, areaM2: 0, areaHa: 0, colSpan: 0, rowSpan: 0 };
    }
 
    const colCount = Math.round((info.eastLine - info.westLine) / info.lngStep);
    const rowCount = Math.round((info.northLine - info.southLine) / info.latStep);
    const cells = [];
 
    for (let row = 0; row < rowCount; row++) {
      const north = info.northLine - info.latStep * row;
      const south = info.northLine - info.latStep * (row + 1);
 
      for (let col = 0; col < colCount; col++) {
        const west = info.westLine + info.lngStep * col;
        const east = info.westLine + info.lngStep * (col + 1);
        const corners = [
          L.latLng(north, west),
          L.latLng(north, east),
          L.latLng(south, east),
          L.latLng(south, west)
        ];
 
        if (polygonIntersectsCell(points, corners)) {
          cells.push({ row, col, key: `${col}_${row}` });
        }
      }
    }
 
    const gridSize = Number(session.gridSize || 100);
    const areaM2 = cells.length * gridSize * gridSize;
    const cols = cells.map(cell => cell.col);
    const rows = cells.map(cell => cell.row);
    const colSpan = cols.length ? Math.max(...cols) - Math.min(...cols) + 1 : 0;
    const rowSpan = rows.length ? Math.max(...rows) - Math.min(...rows) + 1 : 0;
 
    return {
      cells,
      gridCount: cells.length,
      areaM2,
      areaHa: areaM2 / 10000,
      colSpan,
      rowSpan
    };
  }
 
  function getLatLngsFromLayer(layer) {
    if (!layer || !layer.getLatLngs) return [];
    const latlngs = layer.getLatLngs();
    if (Array.isArray(latlngs[0])) return latlngs[0];
    return latlngs;
  }
 
  function getPolygonCenter(points) {
    const pts = points.slice(0, -1).length ? points.slice(0, -1) : points;
    const lat = pts.reduce((sum, pnt) => sum + pnt.lat, 0) / pts.length;
    const lng = pts.reduce((sum, pnt) => sum + pnt.lng, 0) / pts.length;
    return L.latLng(lat, lng);
  }
 
  function createMeasureNumberMarker(number, latlng) {
    return L.marker(latlng, {
      interactive: false,
      icon: L.divIcon({
        className: "",
        html: `<div class="measureNumberLabel">${number}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      })
    });
  }
 
  // 面積減算（試験版）：親区域内に完全包含され、互いに交差しない穴のみ許可する。
  // 境界交差を黙って近似せず拒否することで、誤った面積表示を防止する。
  function polygonEdgesCross(a, b) {
    const x = normalizePolygonPoints(a), y = normalizePolygonPoints(b);
    for (let i = 0; i < x.length - 1; i++) {
      for (let j = 0; j < y.length - 1; j++) {
        if (segmentsIntersect(x[i], x[i + 1], y[j], y[j + 1])) return true;
      }
    }
    return false;
  }
  function validSubtractRing(measurement, ring) {
    const outer = normalizePolygonPoints(getLatLngsFromLayer(measurement.layer));
    const holes = measurement.subtractRings || [];
    if (ring.length < 4 || calculatePolygonAreaM2(ring) <= 0) return false;
    if (polygonEdgesCross(outer, ring) || !ring.slice(0, -1).every(p => pointInPolygon(p, outer))) return false;
    return holes.every(hole => !polygonEdgesCross(hole, ring) &&
      !pointInPolygon(ring[0], hole) && !pointInPolygon(hole[0], ring));
  }
  function updateSubtractGeometry(measurement) {
    if (!measurement?.layer) return;
    const outer = normalizePolygonPoints(getLatLngsFromLayer(measurement.layer));
    const holes = measurement.subtractRings || [];
    measurement.layer.setLatLngs(holes.length ? [outer.slice(0, -1), ...holes.map(h => h.slice(0, -1))] : outer.slice(0, -1));
    measurement.layer.options.fillRule = "evenodd";
    if (measurement.layer._path) measurement.layer._path.setAttribute("fill-rule", "evenodd");
  }
  function cancelSubtractDrawing() {
    if (!subtractDrawing) return;
    if (subtractDrawing.preview) map.removeLayer(subtractDrawing.preview);
    subtractDrawing = null;
    map.doubleClickZoom.enable();
    if (measureSubtractStatus) measureSubtractStatus.textContent = "";
  }
  function commitSubtractDrawing() {
    if (!subtractDrawing) return;
    const { measurement, points } = subtractDrawing;
    const ring = normalizePolygonPoints(points.slice());
    if (!validSubtractRing(measurement, ring)) {
      alert("減算区域は元の区域の内側に収め、境界や既存の減算区域と重ならないよう指定してください。今回は保存されません。");
      cancelSubtractDrawing();
      return;
    }
    measurement.subtractRings = [...(measurement.subtractRings || []), cloneLatLngPoints(ring)];
    cancelSubtractDrawing();
    updateSubtractGeometry(measurement);
    refreshMeasurementStats(measurement);
    updateMeasureSummaryBanner();
    renderMeasureList();
    applyMeasurementLayerFilter();
    if (measureSubtractStatus) measureSubtractStatus.textContent = "減算区域を追加しました。保存で編集を終了できます。";
  }
  if (startMeasureSubtract) startMeasureSubtract.addEventListener("click", () => {
    if (!selectedMeasurement || measurementVertexEditState) return;
    cancelSubtractDrawing();
    setMeasureMode(false);
    cancelDrawMode();
    subtractDrawing = { measurement: selectedMeasurement, points: [], preview: L.polyline([], {color:"#dc2626", weight:3, dashArray:"6,5", interactive:false}).addTo(map) };
    map.doubleClickZoom.disable();
    if (measureSubtractStatus) measureSubtractStatus.textContent = "地図を3点以上クリックし、ダブルクリックで減算区域を確定（Escで中止）";
  });
  if (clearMeasureSubtract) clearMeasureSubtract.addEventListener("click", () => {
    if (!selectedMeasurement) return;
    cancelSubtractDrawing();
    selectedMeasurement.subtractRings = [];
    updateSubtractGeometry(selectedMeasurement);
    refreshMeasurementStats(selectedMeasurement);
    updateMeasureSummaryBanner();
    renderMeasureList();
    if (measureSubtractStatus) measureSubtractStatus.textContent = "減算区域をすべて解除しました。";
  });
  map.on("dblclick", e => {
    if (!subtractDrawing) return;
    L.DomEvent.stop(e);
    commitSubtractDrawing();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") cancelSubtractDrawing(); });

  function refreshMeasurementStats(measurement) {
    const points = getLatLngsFromLayer(measurement.layer);
    const normalized = normalizePolygonPoints(points);
    measurement.points = normalized;
    // 既存の単純合算を維持し、区域内の穴だけを個別に差し引く。
    const gross = calculatePolygonAreaM2(normalized);
    const holes = measurement.subtractRings || [];
    const validHoles = holes.every((hole, i) => {
      const others = measurement.subtractRings;
      measurement.subtractRings = others.filter((_, j) => j !== i);
      const valid = validSubtractRing(measurement, hole);
      measurement.subtractRings = others;
      return valid;
    });
    if (!validHoles && holes.length) {
      // 親区域の頂点編集で穴が無効になった場合、誤った差引面積を出さない。
      measurement.subtractRings = [];
    }
    updateSubtractGeometry(measurement);
    measurement.areaM2 = Math.max(0, gross - (measurement.subtractRings || []).reduce((sum, hole) => sum + calculatePolygonAreaM2(hole), 0));
    measurement.areaHa = measurement.areaM2 / 10000;
    measurement.gridRange = calculateGridRange(normalized);
 
    if (measurement.labelMarker) {
      measurement.labelMarker.setLatLng(getPolygonCenter(normalized));
    }
 
    measurement.layer.bindTooltip(
      `${measurement.number} ${escapeHtml(getMeasurementDisplayName(measurement))}<br>` +
      `面積：${formatNumber(measurement.areaM2)}㎡ / ${formatNumber(measurement.areaHa, 3)}ha<br>` +
      `範囲：${measurement.gridRange.gridCount}グリッド / ${formatNumber(measurement.gridRange.areaM2)}㎡ / ${formatNumber(measurement.gridRange.areaHa, 3)}ha`,
      { sticky: true }
    );
  }
 
  function refreshAllMeasurementStats() {
    measurements.forEach(refreshMeasurementStats);
    updateMeasureSummaryBanner();
    renderMeasureList();
  }
 
 
  function setMeasureNumberMarkerIcon(marker, number) {
    if (!marker) return;
    marker.setIcon(L.divIcon({
      className: "",
      html: `<div class="measureNumberLabel">${number}</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    }));
  }
 
  function renumberMeasurements() {
    measurements.forEach((item, index) => {
      item.number = index + 1;
      setMeasureNumberMarkerIcon(item.labelMarker, item.number);
      refreshMeasurementStats(item);
    });
    measureSerial = measurements.length + 1;
    applyMeasurementLayerFilter();
  }
 
  function updateMeasureSummaryBanner() {
    const hasMeasurements = measurements.length > 0;
    if (!hasMeasurements) {
      measureSummaryManuallyHidden = false;
    }
    const shouldShow = hasMeasurements && !measureSummaryManuallyHidden;
    if (measureSummaryBanner) {
      measureSummaryBanner.classList.toggle("is-hidden", !shouldShow);
      measureSummaryBanner.setAttribute("aria-hidden", shouldShow ? "false" : "true");
    }
 
    const totalAreaM2 = measurements.reduce((sum, item) => sum + (item.areaM2 || 0), 0);
    const uniqueCells = new Map();
 
    measurements.forEach(item => {
      (item.gridRange?.cells || []).forEach(cell => uniqueCells.set(cell.key, cell));
    });
 
    const gridSize = Number(session.gridSize || 100);
    const totalGridAreaM2 = uniqueCells.size * gridSize * gridSize;
    const cells = Array.from(uniqueCells.values());
    const cols = cells.map(cell => cell.col);
    const rows = cells.map(cell => cell.row);
    const colSpan = cols.length ? Math.max(...cols) - Math.min(...cols) + 1 : 0;
    const rowSpan = rows.length ? Math.max(...rows) - Math.min(...rows) + 1 : 0;
 
    if (measureTotalAreaM2) measureTotalAreaM2.textContent = formatNumber(totalAreaM2);
    if (measureTotalAreaHa) measureTotalAreaHa.textContent = formatNumber(totalAreaM2 / 10000, 3);
    if (measureTotalGridCount) measureTotalGridCount.textContent = formatNumber(uniqueCells.size);
    if (measureGridAreaM2) measureGridAreaM2.textContent = formatNumber(totalGridAreaM2);
    if (measureGridAreaHa) measureGridAreaHa.textContent = formatNumber(totalGridAreaM2 / 10000, 3);
    if (measureGridSpan) measureGridSpan.textContent = `横${colSpan} × 縦${rowSpan}`;
    if (measureShapeCount) measureShapeCount.textContent = formatNumber(measurements.length);
  }
 
  function renderMeasureList() {
    if (!measureList) return;

    const createTextDiv = (text) => {
      const div = document.createElement("div");
      div.textContent = text;
      return div;
    };
    const createStrongLine = (prefix, values) => {
      const div = document.createElement("div");
      div.append(document.createTextNode(prefix));
      values.forEach((value, index) => {
        const strong = document.createElement("strong");
        strong.textContent = value;
        div.append(strong);
        if (index < values.length - 1) div.append(document.createTextNode(" / "));
      });
      return div;
    };

    measureList.replaceChildren();
    if (measureIndividualCards) measureIndividualCards.replaceChildren();

    if (!measurements.length) {
      const empty = document.createElement("p");
      empty.className = "emptyMeasure";
      empty.textContent = "計測図形はありません。";
      measureList.append(empty);
      if (measureIndividualCards) {
        const cardEmpty = document.createElement("div");
        cardEmpty.className = "measureIndividualEmpty";
        cardEmpty.textContent = "計測図形はありません。";
        measureIndividualCards.append(cardEmpty);
      }
      return;
    }

    measurements.forEach(item => {
      const listItem = document.createElement("div");
      listItem.className = "measureListItem";

      const header = document.createElement("div");
      header.className = "measureListItemHeader";
      const title = document.createElement("span");
      title.textContent = `${item.number} ${getMeasurementDisplayName(item)}`;
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.dataset.measureDelete = String(item.id);
      deleteButton.textContent = "削除";
      header.append(title, deleteButton);

      const nameLabel = document.createElement("label");
      nameLabel.className = "measureNameEditLabel";
      nameLabel.append(document.createTextNode("名称"));
      const nameInput = document.createElement("input");
      nameInput.className = "measureNameInput";
      nameInput.type = "text";
      nameInput.value = getMeasurementDisplayName(item);
      nameInput.dataset.measureName = String(item.id);
      nameInput.placeholder = "名称未設定";
      nameLabel.append(nameInput);

      const styleRow = document.createElement("div");
      styleRow.className = "measureMiniStyleRow";
      [["線", "measureLineColor", item.style.lineColor], ["塗", "measureFillColor", item.style.fillColor]].forEach(([labelText, dataKey, value]) => {
        const label = document.createElement("label");
        label.append(document.createTextNode(`${labelText} `));
        const input = document.createElement("input");
        input.type = "color";
        input.value = value;
        input.dataset[dataKey] = String(item.id);
        label.append(input);
        styleRow.append(label);
      });

      const rangeRow = document.createElement("div");
      rangeRow.className = "measureMiniStyleRow";
      const opacityLabel = document.createElement("label");
      opacityLabel.append(document.createTextNode("透明度 "));
      const opacityInput = document.createElement("input");
      opacityInput.type = "range";
      opacityInput.min = "5";
      opacityInput.max = "80";
      opacityInput.value = String(Math.round(item.style.opacity * 100));
      opacityInput.dataset.measureOpacity = String(item.id);
      opacityLabel.append(opacityInput);
      const weightLabel = document.createElement("label");
      weightLabel.append(document.createTextNode("線幅 "));
      const weightInput = document.createElement("input");
      weightInput.type = "range";
      weightInput.min = "1";
      weightInput.max = "10";
      weightInput.value = String(item.style.weight);
      weightInput.dataset.measureWeight = String(item.id);
      weightLabel.append(weightInput);
      rangeRow.append(opacityLabel, weightLabel);

      listItem.append(
        header,
        nameLabel,
        styleRow,
        rangeRow,
        createStrongLine("面積：", [`${formatNumber(item.areaM2)}㎡`, `${formatNumber(item.areaHa, 3)}ha`]),
        createStrongLine("範囲：", [`${formatNumber(item.gridRange.gridCount)}グリッド`]),
        createTextDiv(`概算：${formatNumber(item.gridRange.areaM2)}㎡ / ${formatNumber(item.gridRange.areaHa, 3)}ha`),
        createTextDiv(`グリッド：横${item.gridRange.colSpan} × 縦${item.gridRange.rowSpan}`)
      );
      measureList.append(listItem);

      if (measureIndividualCards) {
        const card = document.createElement("div");
        card.className = "measureIndividualCard";
        card.style.setProperty("--measure-card-color", item.style.lineColor);
        const cardHeader = document.createElement("div");
        cardHeader.className = "measureIndividualCardHeader";
        const cardTitle = document.createElement("span");
        cardTitle.textContent = `${item.number} ${getMeasurementDisplayName(item)}`;
        const cardType = document.createElement("span");
        cardType.textContent = item.type === "freehand" ? "フリーハンド" : "折れ線";
        cardHeader.append(cardTitle, cardType);
        const cardBody = document.createElement("div");
        cardBody.className = "measureIndividualCardBody";
        [
          `面積：${formatNumber(item.areaM2)}㎡`,
          `面積：${formatNumber(item.areaHa, 3)}ha`,
          `範囲：${formatNumber(item.gridRange.gridCount)}グリッド`,
          `概算：${formatNumber(item.gridRange.areaM2)}㎡`,
          `概算：${formatNumber(item.gridRange.areaHa, 3)}ha`,
          `グリッド：横${item.gridRange.colSpan} × 縦${item.gridRange.rowSpan}`
        ].forEach(text => cardBody.append(createTextDiv(text)));
        // 個別結果のみ減算面積を追記。既存の面積表示は差引後面積のまま維持する。
        if ((item.subtractRings || []).length) {
          const deductedM2 = (item.subtractRings || []).reduce((sum, ring) => sum + calculatePolygonAreaM2(ring), 0);
          cardBody.append(createTextDiv(`減算面積：${formatNumber(deductedM2)}㎡ / ${formatNumber(deductedM2 / 10000, 3)}ha`));
        }
        card.append(cardHeader, cardBody);
        measureIndividualCards.append(card);
      }
    });

    bindMeasureListEvents();
  }
 
 
  function updateMeasurementName(id, name) {
    const item = measurements.find(entry => entry.id === id);
    if (!item) return;
    item.name = (name || "").trim() || "名称未設定";
    refreshMeasurementStats(item);
    renderMeasureList();
    applyMeasurementLayerFilter();
  }
 
  function updateMeasurementStyle(id, patch) {
    const item = measurements.find(entry => entry.id === id);
    if (!item) return;
    item.style = { ...item.style, ...patch };
    applyMeasurementStyle(item);
    refreshMeasurementStats(item);
    renderMeasureList();
    applyMeasurementLayerFilter();
  }
 
  function bindMeasureListEvents() {
    if (!measureList) return;
 
    measureList.querySelectorAll("[data-measure-delete]").forEach(btn => {
      btn.addEventListener("click", () => deleteMeasurement(btn.dataset.measureDelete));
    });
 
    measureList.querySelectorAll("[data-measure-name]").forEach(input => {
      input.addEventListener("change", () => updateMeasurementName(input.dataset.measureName, input.value));
      input.addEventListener("keydown", event => {
        if (event.key === "Enter") input.blur();
      });
    });
 
    measureList.querySelectorAll("[data-measure-line-color]").forEach(input => {
      input.addEventListener("input", () => updateMeasurementStyle(input.dataset.measureLineColor, { lineColor: input.value }));
    });
 
    measureList.querySelectorAll("[data-measure-fill-color]").forEach(input => {
      input.addEventListener("input", () => updateMeasurementStyle(input.dataset.measureFillColor, { fillColor: input.value }));
    });
 
    measureList.querySelectorAll("[data-measure-opacity]").forEach(input => {
      input.addEventListener("input", () => updateMeasurementStyle(input.dataset.measureOpacity, { opacity: Number(input.value) / 100 }));
    });
 
    measureList.querySelectorAll("[data-measure-weight]").forEach(input => {
      input.addEventListener("input", () => updateMeasurementStyle(input.dataset.measureWeight, { weight: Number(input.value) }));
    });
  }
 
  function clearSelectedMeasurementStyle() {
    if (!selectedMeasurement) return;
    applyMeasurementStyle(selectedMeasurement);
    selectedMeasurement = null;
  }

  function cloneLatLngPoints(points) {
    return (points || []).map(point => L.latLng(Number(point.lat), Number(point.lng)));
  }

  function setMeasurementVertexActionState(active) {
    if (measureVertexEditActions) measureVertexEditActions.style.display = active ? "block" : "none";
    if (startMeasureVertexEdit) startMeasureVertexEdit.disabled = active;
  }

  function clearMeasurementVertexHandles() {
    if (!measurementVertexEditState) return;
    [...(measurementVertexEditState.markers || []), ...(measurementVertexEditState.midpointMarkers || [])].forEach(marker => {
      if (measureLayer.hasLayer(marker)) measureLayer.removeLayer(marker);
    });
    measurementVertexEditState.markers = [];
    measurementVertexEditState.midpointMarkers = [];
  }

  function applyMeasurementVertexPositions(measurement, markers, renderList = false) {
    if (!measurement?.layer || !Array.isArray(markers) || markers.length < 3) return;
    const openPoints = markers.map(marker => marker.getLatLng());
    measurement.layer.setLatLngs(openPoints);
    refreshMeasurementStats(measurement);
    updateMeasureSummaryBanner();
    if (renderList) renderMeasureList();
    applyMeasurementLayerFilter();
  }

  function setMeasurementVertexDeleteMode(active) {
    if (!measurementVertexEditState) return;
    measurementVertexEditState.deleteMode = !!active;
    if (addMeasureVertexMode) addMeasureVertexMode.classList.toggle("active", !active);
    if (deleteMeasureVertexMode) {
      deleteMeasureVertexMode.classList.toggle("active", !!active);
      deleteMeasureVertexMode.textContent = active ? "削除モード終了" : "頂点削除";
    }
    (measurementVertexEditState.markers || []).forEach(marker => {
      const el = marker.getElement();
      if (el) el.classList.toggle("measureVertexDeleteMode", !!active);
    });
  }

  function rebuildMeasurementVertexHandles() {
    if (!measurementVertexEditState?.measurement?.layer) return;
    const state = measurementVertexEditState;
    const measurement = state.measurement;
    const points = normalizePolygonPoints(getLatLngsFromLayer(measurement.layer)).slice(0, -1);
    clearMeasurementVertexHandles();

    state.markers = points.map((point, index) => {
      const marker = L.marker(point, {
        draggable: true,
        keyboard: false,
        zIndexOffset: 1200,
        icon: L.divIcon({
          className: "",
          html: '<div class="measureVertexHandle" title="ドラッグして頂点を移動"></div>',
          iconSize: [14, 14], iconAnchor: [7, 7]
        })
      }).addTo(measureLayer);
      marker.on("drag", () => {
        if (!measurementVertexEditState || measurementVertexEditState.measurement !== measurement) return;
        applyMeasurementVertexPositions(measurement, measurementVertexEditState.markers, false);
      });
      marker.on("dragend", () => {
        if (!measurementVertexEditState || measurementVertexEditState.measurement !== measurement) return;
        applyMeasurementVertexPositions(measurement, measurementVertexEditState.markers, true);
        rebuildMeasurementVertexHandles();
      });
      marker.on("click", e => {
        if (e.originalEvent) L.DomEvent.stop(e.originalEvent);
        if (!measurementVertexEditState?.deleteMode) return;
        if (measurementVertexEditState.markers.length <= 3) {
          alert("面積計測は3頂点未満にできません。");
          return;
        }
        const remaining = measurementVertexEditState.markers
          .filter(item => item !== marker)
          .map(item => item.getLatLng());
        measurement.layer.setLatLngs(remaining);
        refreshMeasurementStats(measurement);
        updateMeasureSummaryBanner();
        renderMeasureList();
        applyMeasurementLayerFilter();
        rebuildMeasurementVertexHandles();
      });
      return marker;
    });

    state.midpointMarkers = points.map((point, index) => {
      const next = points[(index + 1) % points.length];
      const midpoint = L.latLng((point.lat + next.lat) / 2, (point.lng + next.lng) / 2);
      const marker = L.marker(midpoint, {
        keyboard: false,
        zIndexOffset: 1150,
        icon: L.divIcon({
          className: "",
          html: '<div class="measureVertexAddHandle" title="クリックして頂点を追加">＋</div>',
          iconSize: [16, 16], iconAnchor: [8, 8]
        })
      }).addTo(measureLayer);
      marker.on("click", e => {
        if (e.originalEvent) L.DomEvent.stop(e.originalEvent);
        if (!measurementVertexEditState || measurementVertexEditState.measurement !== measurement) return;
        const current = measurementVertexEditState.markers.map(item => item.getLatLng());
        current.splice(index + 1, 0, marker.getLatLng());
        measurement.layer.setLatLngs(current);
        refreshMeasurementStats(measurement);
        updateMeasureSummaryBanner();
        renderMeasureList();
        applyMeasurementLayerFilter();
        rebuildMeasurementVertexHandles();
      });
      return marker;
    });
    setMeasurementVertexDeleteMode(!!state.deleteMode);
  }

  function cancelMeasurementVertexEdit(restoreOriginal = true) {
    if (!measurementVertexEditState) {
      setMeasurementVertexActionState(false);
      return;
    }
    const { measurement, originalPoints } = measurementVertexEditState;
    clearMeasurementVertexHandles();
    if (restoreOriginal && measurement?.layer && Array.isArray(originalPoints) && originalPoints.length >= 4) {
      measurement.layer.setLatLngs(originalPoints.slice(0, -1));
      refreshMeasurementStats(measurement);
      updateMeasureSummaryBanner();
      renderMeasureList();
      applyMeasurementLayerFilter();
    }
    measurementVertexEditState = null;
    if (addMeasureVertexMode) addMeasureVertexMode.classList.add("active");
    if (deleteMeasureVertexMode) {
      deleteMeasureVertexMode.classList.remove("active");
      deleteMeasureVertexMode.textContent = "頂点削除";
    }
    setMeasurementVertexActionState(false);
  }

  function saveMeasurementVertexEdit() {
    if (!measurementVertexEditState) return;
    const measurement = measurementVertexEditState.measurement;
    clearMeasurementVertexHandles();
    measurementVertexEditState = null;
    if (addMeasureVertexMode) addMeasureVertexMode.classList.add("active");
    if (deleteMeasureVertexMode) {
      deleteMeasureVertexMode.classList.remove("active");
      deleteMeasureVertexMode.textContent = "頂点削除";
    }
    setMeasurementVertexActionState(false);
    if (measurement) {
      refreshMeasurementStats(measurement);
      updateMeasureSummaryBanner();
      renderMeasureList();
      applyMeasurementLayerFilter();
    }
  }

  function beginMeasurementVertexEdit(measurement) {
    if (!measurement?.layer) return;
    if (measurementVertexEditState) cancelMeasurementVertexEdit(true);
    const normalized = normalizePolygonPoints(getLatLngsFromLayer(measurement.layer));
    if (normalized.length < 4) return;
    measurementVertexEditState = {
      measurement,
      originalPoints: cloneLatLngPoints(normalized),
      markers: [], midpointMarkers: [], deleteMode: false
    };
    rebuildMeasurementVertexHandles();
    setMeasurementVertexActionState(true);
  }

  function selectMeasurement(measurement) {
    if (measurementVertexEditState) cancelMeasurementVertexEdit(true);
    shapeEditPanel.style.display = "none";
    clearSelectedShapeStyle();
    clearSelectedMeasurementStyle();
    selectedMeasurement = measurement;
    if (!measurement || !measurement.layer) return;

    if (measurement.layer.setStyle) {
      measurement.layer.setStyle({
        color: "#2563eb",
        weight: Math.max(Number(measurement.style?.weight || 4) + 3, 6),
        opacity: 1
      });
    }

    if (measureEditName) measureEditName.value = getMeasurementDisplayName(measurement);
    if (measureEditLineColor) measureEditLineColor.value = measurement.style.lineColor || measureSettings.lineColor;
    if (measureEditFillColor) measureEditFillColor.value = measurement.style.fillColor || measureSettings.fillColor;
    if (measureEditOpacity) {
      const opacity = Math.round(Number(measurement.style.opacity ?? measureSettings.opacity) * 100);
      measureEditOpacity.value = String(opacity);
      if (measureEditOpacityValue) measureEditOpacityValue.textContent = String(opacity);
    }
    if (measureEditWeight) {
      const weight = Number(measurement.style.weight || measureSettings.weight);
      measureEditWeight.value = String(weight);
      if (measureEditWeightValue) measureEditWeightValue.textContent = String(weight);
    }

    if (measureSubtractStatus) measureSubtractStatus.textContent = `減算区域：${(measurement.subtractRings || []).length}件`;
    if (measureEditPanel) measureEditPanel.style.display = "block";
  }

  function attachMeasurementEvents(measurement) {
    if (!measurement?.layer) return;
    const layer = measurement.layer;
    layer.off("contextmenu");
    layer.on("contextmenu", e => {
      if (e.originalEvent) {
        e.originalEvent.preventDefault();
        e.originalEvent.stopPropagation();
        if (e.originalEvent.stopImmediatePropagation) e.originalEvent.stopImmediatePropagation();
      }
      window.fireGridSuppressNextClick = true;
      selectMeasurement(measurement);
    });
  }

  function addMeasurement(points, sourceType) {
    const normalized = normalizePolygonPoints(points);
    if (normalized.length < 4) {
      alert("面積を算出するには、3点以上で範囲を囲ってください。");
      return;
    }
 
    const style = getMeasureStyleSnapshot();
    const layer = L.polygon(normalized, getMeasureStyleOptions(style)).addTo(measureLayer);
    const number = measurements.length + 1;
    const id = Date.now() + "_" + Math.random().toString(16).slice(2);
    const labelMarker = createMeasureNumberMarker(number, getPolygonCenter(normalized)).addTo(measureLayer);
 
    const measurement = {
      id,
      number,
      name: "名称未設定",
      type: sourceType,
      style,
      layer,
      labelMarker,
      points: normalized,
      areaM2: 0,
      areaHa: 0,
      gridRange: { cells: [], gridCount: 0, areaM2: 0, areaHa: 0, colSpan: 0, rowSpan: 0 },
      visible: true
    };
 
    layer._fireGridMeasurementId = id;
    attachMeasurementEvents(measurement);
 
    measurements.push(measurement);
    refreshMeasurementStats(measurement);
    updateMeasureSummaryBanner();
    renderMeasureList();
    applyMeasurementLayerFilter();
  }
 
  function deleteMeasurement(id) {
    const target = measurements.find(item => item.id === id);
    if (!target) return;

    if (measurementVertexEditState?.measurement === target) {
      clearMeasurementVertexHandles();
      measurementVertexEditState = null;
      setMeasurementVertexActionState(false);
    }
    if (selectedMeasurement === target) {
      selectedMeasurement = null;
      if (measureEditPanel) measureEditPanel.style.display = "none";
    }
 
    if (subtractDrawing?.measurement === target) cancelSubtractDrawing();
    measureLayer.removeLayer(target.layer);
    if (target.labelMarker) measureLayer.removeLayer(target.labelMarker);
    measurements = measurements.filter(item => item.id !== id);
    renumberMeasurements();
    updateMeasureSummaryBanner();
    renderMeasureList();
    applyMeasurementLayerFilter();
  }
 
  function clearLastMeasurement() {
    const target = measurements[measurements.length - 1];
    if (target) deleteMeasurement(target.id);
  }
 
  function clearAllMeasurements() {
    if (!measurements.length) return;
    const result = confirm("計測図形をすべて削除しますか？");
    if (!result) return;
    cancelSubtractDrawing();
    measureLayer.clearLayers();
    measurements = [];
    selectedMeasurement = null;
    measurementVertexEditState = null;
    setMeasurementVertexActionState(false);
    if (measureEditPanel) measureEditPanel.style.display = "none";
    measureSerial = 1;
    updateMeasureSummaryBanner();
    renderMeasureList();
    applyMeasurementLayerFilter();
  }
 
  function applyMeasureStyleToAll() {
    // 上部の計測設定は、次に作成する計測図形の初期設定として使用します。
    // 作成済みの図形は個別カードで名称・線色・塗り・透明度・線幅を編集します。
    updateMeasureStatus();
  }
 
  function getMeasurePreviewOptions() {
    return {
      color: measureSettings.lineColor,
      weight: measureSettings.weight,
      opacity: 1,
      fill: true,
      fillColor: measureSettings.fillColor,
      fillOpacity: Math.max(measureSettings.opacity * 0.55, 0.10),
      interactive: false
    };
  }
 
  function drawMeasurePolylinePreview(extraLatLng) {
    if (measurePolylinePreview) {
      map.removeLayer(measurePolylinePreview);
      measurePolylinePreview = null;
    }
 
    const previewPoints = extraLatLng ? [...measurePolylinePoints, extraLatLng] : [...measurePolylinePoints];
    if (previewPoints.length < 1) return;
 
    if (previewPoints.length < 3) {
      measurePolylinePreview = L.polyline(previewPoints, getMeasurePreviewOptions()).addTo(map);
    } else {
      measurePolylinePreview = L.polygon(normalizePolygonPoints(previewPoints), getMeasurePreviewOptions()).addTo(map);
    }
  }
 
  function handleMeasurePolylineClick(latlng) {
    measurePolylinePoints.push(latlng);
    drawMeasurePolylinePreview();
  }
 
  function finishMeasurePolyline() {
    if (measurePolylineClickTimer) {
      clearTimeout(measurePolylineClickTimer);
      measurePolylineClickTimer = null;
    }
 
    if (measurePolylinePoints.length >= 3) {
      addMeasurement(measurePolylinePoints, "polyline");
    }
 
    resetMeasureDrawingState();
  }
 
  function startMeasureFreehand(latlng) {
    measureFreehandDrawing = true;
    measureFreehandPoints = [latlng];
    map.dragging.disable();
    measureFreehandLine = L.polyline(measureFreehandPoints, getMeasurePreviewOptions()).addTo(map);
  }
 
  function continueMeasureFreehand(latlng) {
    if (!measureFreehandDrawing || !measureFreehandLine) return;
    measureFreehandPoints.push(latlng);
 
    if (measureFreehandPoints.length < 3) {
      measureFreehandLine.setLatLngs(measureFreehandPoints);
    } else {
      const closedPoints = normalizePolygonPoints(measureFreehandPoints);
      if (measureFreehandLine instanceof L.Polygon) {
        measureFreehandLine.setLatLngs(closedPoints);
      } else {
        map.removeLayer(measureFreehandLine);
        measureFreehandLine = L.polygon(closedPoints, getMeasurePreviewOptions()).addTo(map);
      }
    }
  }
 
  function finishMeasureFreehand() {
    if (!measureFreehandDrawing) return;
 
    map.dragging.enable();
 
    if (measureFreehandLine) {
      map.removeLayer(measureFreehandLine);
      measureFreehandLine = null;
    }
 
    if (measureFreehandPoints.length >= 3) {
      addMeasurement(measureFreehandPoints, "freehand");
    }
 
    measureFreehandDrawing = false;
    measureFreehandPoints = [];
  }
 
  function setupMeasureEvents() {
    if (!measureModeBtn) return;

    if (measureSummaryCloseBtn) {
      measureSummaryCloseBtn.addEventListener("click", () => {
        measureSummaryManuallyHidden = true;
        updateMeasureSummaryBanner();
      });
    }
 
    measureModeBtn.addEventListener("click", () => setMeasureMode(true));
    measureModeEndBtn.addEventListener("click", () => setMeasureMode(false));
 
    if (measureDrawType) {
      measureDrawType.addEventListener("change", () => {
        measureSettings.type = measureDrawType.value;
        resetMeasureDrawingState();
        resetDistanceStart();
        window.fireGridSuppressNextClick = false;
 
        if (measureSettings.type !== "none") {
          setMeasureMode(true);
        }
 
        if (measureSettings.active && measureSettings.type === "polyline") {
          map.doubleClickZoom.disable();
        } else if (measureSettings.type !== "polyline") {
          map.doubleClickZoom.enable();
        }
 
        updateMeasureStatus();
      });
    }
 
    measureLinePresets.forEach(btn => {
      btn.addEventListener("click", () => {
        measureLinePresets.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        measureSettings.lineColor = btn.dataset.color;
        measureLineColor.value = measureSettings.lineColor;
        applyMeasureStyleToAll();
      });
    });
 
    measureFillPresets.forEach(btn => {
      btn.addEventListener("click", () => {
        measureFillPresets.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        measureSettings.fillColor = btn.dataset.color;
        measureFillColor.value = measureSettings.fillColor;
        applyMeasureStyleToAll();
      });
    });
 
    measureLineColor.addEventListener("input", () => {
      measureSettings.lineColor = measureLineColor.value;
      measureLinePresets.forEach(b => b.classList.remove("active"));
      applyMeasureStyleToAll();
    });
 
    measureFillColor.addEventListener("input", () => {
      measureSettings.fillColor = measureFillColor.value;
      measureFillPresets.forEach(b => b.classList.remove("active"));
      applyMeasureStyleToAll();
    });
 
    measureOpacity.addEventListener("input", () => {
      measureSettings.opacity = Number(measureOpacity.value) / 100;
      measureOpacityValue.textContent = measureOpacity.value;
      applyMeasureStyleToAll();
    });
 
    measureWeight.addEventListener("input", () => {
      measureSettings.weight = Number(measureWeight.value);
      measureWeightValue.textContent = measureSettings.weight;
      applyMeasureStyleToAll();
    });
 
    clearLastMeasureBtn.addEventListener("click", () => { if (measureSettings.type === "distance") clearLastDistance(); else clearLastMeasurement(); });
    clearAllMeasureBtn.addEventListener("click", () => { if (measureSettings.type === "distance") clearAllDistances(); else clearAllMeasurements(); });
 
    updateMeasureStatus();
    updateMeasureSummaryBanner();
    renderMeasureList();
  }
 
  function getBearingDegrees(a, b) {
    const lat1 = a.lat * Math.PI / 180;
    const lat2 = b.lat * Math.PI / 180;
    const dLng = (b.lng - a.lng) * Math.PI / 180;
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x =
      Math.cos(lat1) * Math.sin(lat2) -
      Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
 
  function createArrowHead(latlng, angle, color) {
    return L.marker(latlng, {
      interactive: true,
      icon: L.divIcon({
        className: "",
        html: `
          <div style="
            width:0;
            height:0;
            border-left:9px solid transparent;
            border-right:9px solid transparent;
            border-bottom:18px solid ${color};
            transform: rotate(${angle}deg);
            transform-origin:center center;
            filter: drop-shadow(0 1px 2px rgba(0,0,0,0.45));
          "></div>
        `,
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      })
    });
  }
 
  function handleLineDrawing(latlng) {
    if (!lineStartPoint) {
      lineStartPoint = latlng;
      return;
    }
 
    const line = L.polyline([lineStartPoint, latlng], getLineOptions());
    finishDrawingLayer(line, makeMeta("line"));
    resetDrawingState();
  }
 
  function handlePolylineDrawing(latlng) {
    polylinePoints.push(latlng);
 
    if (polylinePreview) map.removeLayer(polylinePreview);
 
    polylinePreview = L.polyline(polylinePoints, {
      ...getLineOptions(),
      opacity: Math.max(drawSettings.opacity * 0.55, 0.25)
    }).addTo(map);
  }
 
  function finishPolylineDrawing() {
    if (polylineClickTimer) {
      clearTimeout(polylineClickTimer);
      polylineClickTimer = null;
    }
 
    if (polylinePoints.length < 2) {
      resetDrawingState();
      return;
    }
 
    let layer;
    let meta;
 
    if (drawSettings.fillMode === "semi" && isClosedShape(polylinePoints)) {
      const closedPoints = [...polylinePoints];
      closedPoints[closedPoints.length - 1] = closedPoints[0];
      layer = L.polygon(closedPoints, getShapeOptions());
      meta = makeMeta("polygon");
    } else {
      layer = L.polyline(polylinePoints, getLineOptions());
      meta = makeMeta("polyline");
    }
 
    finishDrawingLayer(layer, meta);
    resetDrawingState();
  }
 
  function handleRectangleDrawing(latlng) {
    if (!shapeStartPoint) {
      shapeStartPoint = latlng;
      return;
    }
 
    const rect = L.rectangle(L.latLngBounds(shapeStartPoint, latlng), getShapeOptions());
    finishDrawingLayer(rect, makeMeta("rectangle"));
    resetDrawingState();
  }
 
  function handleCircleDrawing(latlng) {
    if (!shapeStartPoint) {
      shapeStartPoint = latlng;
      return;
    }
 
    const circle = L.circle(shapeStartPoint, {
      ...getShapeOptions(),
      radius: getDistanceMeters(shapeStartPoint, latlng)
    });
 
    finishDrawingLayer(circle, makeMeta("circle"));
    resetDrawingState();
  }
 
  function handleArrowDrawing(latlng) {
    if (!shapeStartPoint) {
      shapeStartPoint = latlng;
      return;
    }
 
    const angle = getBearingDegrees(shapeStartPoint, latlng);
    const line = L.polyline([shapeStartPoint, latlng], getLineOptions());
    const arrowHead = createArrowHead(latlng, angle, drawSettings.color);
    const group = L.layerGroup([line, arrowHead]);
 
    const meta = makeMeta("arrow");
    group._fireGridMeta = meta;
    group._fireGridArrowLine = line;
    group._fireGridArrowHead = arrowHead;
    group._fireGridArrowAngle = angle;
 
    attachShapeEvents(group, meta, group);
    attachShapeEvents(line, meta, group);
    attachShapeEvents(arrowHead, meta, group);
 
    drawingLayer.addLayer(group);
    drawings.push({ id: meta.id, layer: group, meta });
    applyDrawingLayerFilter();
    resetDrawingState();
  }
 
  function startFreehand(latlng) {
    freehandDrawing = true;
    freehandPoints = [latlng];
    map.dragging.disable();
    freehandLine = L.polyline(freehandPoints, getLineOptions()).addTo(map);
  }
 
  function continueFreehand(latlng) {
    if (!freehandDrawing || !freehandLine) return;
    freehandPoints.push(latlng);
    freehandLine.setLatLngs(freehandPoints);
  }
 
  function finishFreehand() {
    if (!freehandDrawing) return;
 
    map.dragging.enable();
 
    if (freehandLine) {
      map.removeLayer(freehandLine);
      freehandLine = null;
    }
 
    if (freehandPoints.length >= 2) {
      let layer;
      let meta;
 
      if (drawSettings.fillMode === "semi" && isClosedShape(freehandPoints)) {
        const closedPoints = [...freehandPoints, freehandPoints[0]];
        layer = L.polygon(closedPoints, getShapeOptions());
        meta = makeMeta("polygon");
      } else {
        layer = L.polyline(freehandPoints, getLineOptions());
        meta = makeMeta("freehand");
      }
 
      finishDrawingLayer(layer, meta);
    }
 
    freehandDrawing = false;
    freehandPoints = [];
  }
 
  map.on("mousemove", (e) => {
    if (subtractDrawing) {
      const pts = subtractDrawing.points;
      if (pts.length) subtractDrawing.preview.setLatLngs([...pts, e.latlng]);
      return;
    }
    if (measureSettings.active && measureSettings.type === "distance" && distanceStart) {
      updateDistancePreview(e.latlng);
      return;
    }
    if (measureSettings.active && measureSettings.type === "polyline" && measurePolylinePoints.length > 0) {
      drawMeasurePolylinePreview(e.latlng);
      return;
    }
 
    if (measureSettings.active && measureSettings.type === "freehand" && measureFreehandDrawing) {
      continueMeasureFreehand(e.latlng);
      return;
    }
 
    if (dragShapeState) {
      updateShapeDrag(e.latlng);
      return;
    }
 
    if (drawSettings.type === "line" && lineStartPoint) {
      if (linePreview) map.removeLayer(linePreview);
      linePreview = L.polyline([lineStartPoint, e.latlng], {
        ...getLineOptions(),
        opacity: Math.max(drawSettings.opacity * 0.55, 0.25)
      }).addTo(map);
    }
 
    if (drawSettings.type === "polyline" && polylinePoints.length > 0) {
      if (polylinePreview) map.removeLayer(polylinePreview);
      polylinePreview = L.polyline([...polylinePoints, e.latlng], {
        ...getLineOptions(),
        opacity: Math.max(drawSettings.opacity * 0.55, 0.25)
      }).addTo(map);
    }
 
    if ((drawSettings.type === "rectangle" || drawSettings.type === "circle" || drawSettings.type === "arrow") && shapeStartPoint) {
      if (shapePreview) map.removeLayer(shapePreview);
 
      if (drawSettings.type === "rectangle") {
        shapePreview = L.rectangle(L.latLngBounds(shapeStartPoint, e.latlng), {
          ...getShapeOptions(),
          opacity: Math.max(drawSettings.opacity * 0.55, 0.25)
        }).addTo(map);
      }
 
      if (drawSettings.type === "circle") {
        shapePreview = L.circle(shapeStartPoint, {
          ...getShapeOptions(),
          radius: getDistanceMeters(shapeStartPoint, e.latlng),
          opacity: Math.max(drawSettings.opacity * 0.55, 0.25)
        }).addTo(map);
      }
 
      if (drawSettings.type === "arrow") {
        shapePreview = L.polyline([shapeStartPoint, e.latlng], {
          ...getLineOptions(),
          opacity: Math.max(drawSettings.opacity * 0.55, 0.25)
        }).addTo(map);
      }
    }
 
    if (drawSettings.type === "freehand" && freehandDrawing) {
      continueFreehand(e.latlng);
    }
  });
  
   map.on("mousedown", (e) => {
    if (measureSettings.active && measureSettings.type === "freehand") {
      if (e.originalEvent) {
        e.originalEvent.preventDefault();
        e.originalEvent.stopPropagation();
      }
      startMeasureFreehand(e.latlng);
      return;
    }
 
    if (drawSettings.type === "freehand") {
      startFreehand(e.latlng);
    }
  });
 
  map.on("mouseup", () => {
    if (measureSettings.active && measureSettings.type === "freehand") {
      finishMeasureFreehand();
      return;
    }
 
    if (dragShapeState) {
      finishShapeDrag();
      return;
    }
 
    if (drawSettings.type === "freehand") {
      finishFreehand();
    }
  });
 
  map.on("dblclick", (e) => {
    if (measureSettings.active && measureSettings.type === "polyline") {
      if (e.originalEvent) {
        e.originalEvent.preventDefault();
        e.originalEvent.stopPropagation();
      }
      finishMeasurePolyline();
      return;
    }
 
    if (drawSettings.type === "polyline") {
      if (e.originalEvent) {
        e.originalEvent.preventDefault();
        e.originalEvent.stopPropagation();
      }
      finishPolylineDrawing();
    }
  });
 
  document.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
 
    if (e.key === "Escape") {
      pasteMode = false;
      cancelDrawMode();
      setMeasureMode(false);
      return;
    }
 
    if (e.ctrlKey && key === "c" && selectedShape) {
      e.preventDefault();
      copiedShapeData = getShapeData(selectedShape);
      pasteMode = false;
      return;
    }
 
    if (e.ctrlKey && key === "v" && copiedShapeData) {
      e.preventDefault();
      pasteCopiedShape(null);
      return;
    }
 
    if ((e.key === "Delete" || e.key === "Backspace") && selectedShape) {
      e.preventDefault();
      if (shapeGeometryEditState) {
        clearShapeGeometryHandles();
        shapeGeometryEditState = null;
        if (shapeGeometryEditActions) shapeGeometryEditActions.style.display = "none";
        }
      drawingLayer.removeLayer(selectedShape);
      drawings = drawings.filter(d => d.layer !== selectedShape);
      applyDrawingLayerFilter();
      selectedShape = null;
      shapeEditPanel.style.display = "none";
    }
  });
 
  function escapeTextHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  }

  function normalizeTextFontFamily(value) {
    if (value === "serif") return '"Yu Mincho","Hiragino Mincho ProN",serif';
    if (value === "rounded") return '"Hiragino Maru Gothic ProN","Yu Gothic",sans-serif';
    return '"Yu Gothic","Hiragino Kaku Gothic ProN",sans-serif';
  }

  function createTextResizeHandles() {
    return ["nw", "n", "ne", "e", "se", "s", "sw", "w"]
      .map(dir => `<span class="mapTextResizeHandle mapTextResizeHandle-${dir}" data-resize-dir="${dir}" aria-hidden="true"></span>`)
      .join("");
  }

  function hexColorToRgba(color, opacity) {
    const alpha = Math.max(0, Math.min(1, Number(opacity)));
    const value = String(color || "#ffffff").trim();
    const short = /^#([0-9a-f]{3})$/i.exec(value);
    const full = /^#([0-9a-f]{6})$/i.exec(value);
    let hex = null;
    if (short) hex = short[1].split("").map(ch => ch + ch).join("");
    if (full) hex = full[1];
    if (!hex) return `rgba(255,255,255,${alpha})`;
    return `rgba(${parseInt(hex.slice(0,2),16)},${parseInt(hex.slice(2,4),16)},${parseInt(hex.slice(4,6),16)},${alpha})`;
  }

  function getNormalizedTextVisuals(data) {
    const backgroundOpacity = Number.isFinite(Number(data.backgroundOpacity))
      ? Math.max(0, Math.min(1, Number(data.backgroundOpacity)))
      : 1;
    return {
      backgroundOpacity,
      background: data.backgroundEnabled === false ? "transparent" : hexColorToRgba(data.backgroundColor || "#ffffff", backgroundOpacity),
      border: data.backgroundEnabled === false ? "1px dashed rgba(35,95,180,.72)" : "1px solid rgba(0,0,0,.22)",
      orientation: data.orientation === "vertical" ? "vertical" : "horizontal",
      width: Math.max(60, Math.min(900, Number(data.boxWidth || 240))),
      height: Math.max(30, Math.min(600, Number(data.boxHeight || 80))),
      fontSize: Math.max(12, Math.min(96, Number(data.fontSize || 28))),
      fontWeight: data.bold === false ? "400" : "700",
      color: data.color || "#e60000",
      fontFamily: normalizeTextFontFamily(data.fontFamily)
    };
  }

  function createTextIcon(data, selected = false) {
    const visual = getNormalizedTextVisuals(data);
    const writing = visual.orientation === "vertical"
      ? "writing-mode:vertical-rl;text-orientation:upright;white-space:pre-wrap;"
      : "writing-mode:horizontal-tb;text-orientation:mixed;white-space:pre-wrap;";
    const selectedClass = selected ? " is-selected" : "";
    const handles = selected ? createTextResizeHandles() : "";
    const textStyle = `color:${escapeTextHtml(visual.color)};font-family:${visual.fontFamily};font-size:var(--map-text-font-size)!important;font-weight:${visual.fontWeight};${writing}`;
    const html = `<div class="mapTextLabel${selectedClass}" style="--map-text-font-size:${visual.fontSize}px;background:${escapeTextHtml(visual.background)};border:${visual.border};width:${visual.width}px;height:${visual.height}px;"><span class="mapTextContent" style="${textStyle}">${escapeTextHtml(data.text).replace(/\n/g,'<br>')}</span>${handles}</div>`;
    return L.divIcon({
      className: "mapTextIcon",
      html,
      iconSize: [visual.width, visual.height],
      iconAnchor: [visual.width / 2, visual.height / 2]
    });
  }

  function applyTextStylesToRenderedElement(item) {
    const markerElement = item?.marker?.getElement?.();
    if (!markerElement || !item?.data) return false;
    const labelElement = markerElement.querySelector(".mapTextLabel");
    const contentElement = markerElement.querySelector(".mapTextContent");
    if (!labelElement || !contentElement) return false;

    const visual = getNormalizedTextVisuals(item.data);
    labelElement.style.setProperty("--map-text-font-size", `${visual.fontSize}px`);
    labelElement.style.width = `${visual.width}px`;
    labelElement.style.height = `${visual.height}px`;
    labelElement.style.background = visual.background;
    labelElement.style.border = visual.border;

    contentElement.style.setProperty("font-size", `${visual.fontSize}px`, "important");
    contentElement.style.setProperty("line-height", "1.25", "important");
    contentElement.style.color = visual.color;
    contentElement.style.fontFamily = visual.fontFamily;
    contentElement.style.fontWeight = visual.fontWeight;
    contentElement.style.writingMode = visual.orientation === "vertical" ? "vertical-rl" : "horizontal-tb";
    contentElement.style.textOrientation = visual.orientation === "vertical" ? "upright" : "mixed";
    contentElement.style.whiteSpace = "pre-wrap";

    // ブラウザまたは既存CSSの影響で値が上書きされた場合も、実測値を確認して再適用する。
    const computedSize = Number.parseFloat(window.getComputedStyle(contentElement).fontSize);
    if (!Number.isFinite(computedSize) || Math.abs(computedSize - visual.fontSize) > 0.1) {
      labelElement.style.setProperty("font-size", `${visual.fontSize}px`, "important");
      contentElement.style.setProperty("font-size", `${visual.fontSize}px`, "important");
    }
    contentElement.dataset.appliedFontSize = String(visual.fontSize);
    return true;
  }

  function syncTextEditControlsFromData(data) {
    if (!data) return;
    textEditContent.value = data.text || "";
    textEditColor.value = data.color || "#e60000";
    textEditBackgroundEnabled.checked = data.backgroundEnabled !== false;
    textEditBackgroundColor.value = data.backgroundColor || "#ffffff";
    textEditBackgroundOpacity.value = Math.round((Number.isFinite(Number(data.backgroundOpacity)) ? Math.max(0, Math.min(1, Number(data.backgroundOpacity))) : 1) * 100);
    textEditBackgroundOpacityValue.textContent = textEditBackgroundOpacity.value;
    textEditFontFamily.value = data.fontFamily || "sans-serif";
    textEditFontSize.value = Number(data.fontSize || 28);
    textEditFontSizeValue.textContent = textEditFontSize.value;
    textEditBold.checked = data.bold !== false;
    textEditOrientation.value = data.orientation === "vertical" ? "vertical" : "horizontal";
    textEditBoxWidth.value = Number(data.boxWidth || 240);
    textEditBoxWidthValue.textContent = textEditBoxWidth.value;
    textEditBoxHeight.value = Number(data.boxHeight || 80);
    textEditBoxHeightValue.textContent = textEditBoxHeight.value;
  }

  function readTextEditControls() {
    return {
      text: textEditContent.value,
      color: textEditColor.value,
      backgroundEnabled: textEditBackgroundEnabled.checked,
      backgroundColor: textEditBackgroundColor.value,
      backgroundOpacity: Math.max(0, Math.min(1, Number(textEditBackgroundOpacity.value || 0) / 100)),
      fontFamily: textEditFontFamily.value,
      fontSize: Math.max(12, Math.min(96, Number(textEditFontSize.value || 28))),
      bold: textEditBold.checked,
      orientation: textEditOrientation.value === "vertical" ? "vertical" : "horizontal",
      boxWidth: Math.max(60, Math.min(900, Number(textEditBoxWidth.value || 240))),
      boxHeight: Math.max(30, Math.min(600, Number(textEditBoxHeight.value || 80)))
    };
  }

  function bindTextResizeHandles(item) {
    if (!item?.marker || selectedTextItem !== item) return;
    const markerElement = item.marker.getElement();
    if (!markerElement) return;
    markerElement.querySelectorAll("[data-resize-dir]").forEach(handle => {
      handle.addEventListener("pointerdown", event => {
        event.preventDefault();
        event.stopPropagation();
        const dir = handle.dataset.resizeDir || "se";
        const startX = event.clientX;
        const startY = event.clientY;
        const startWidth = Number(item.data.boxWidth || 240);
        const startHeight = Number(item.data.boxHeight || 80);
        const startPoint = map.latLngToContainerPoint(item.marker.getLatLng());
        const wasMapDragging = map.dragging.enabled();
        if (wasMapDragging) map.dragging.disable();
        if (item.marker.dragging) item.marker.dragging.disable();
        handle.setPointerCapture?.(event.pointerId);

        const onMove = moveEvent => {
          const dx = moveEvent.clientX - startX;
          const dy = moveEvent.clientY - startY;
          const changesWidth = dir.includes("e") || dir.includes("w");
          const changesHeight = dir.includes("n") || dir.includes("s");
          const horizontalSign = dir.includes("e") ? 1 : (dir.includes("w") ? -1 : 0);
          const verticalSign = dir.includes("s") ? 1 : (dir.includes("n") ? -1 : 0);
          const newWidth = changesWidth
            ? Math.max(60, Math.min(900, startWidth + dx * horizontalSign))
            : startWidth;
          const newHeight = changesHeight
            ? Math.max(30, Math.min(600, startHeight + dy * verticalSign))
            : startHeight;
          const widthDelta = newWidth - startWidth;
          const heightDelta = newHeight - startHeight;
          const centerShiftX = changesWidth ? widthDelta * horizontalSign / 2 : 0;
          const centerShiftY = changesHeight ? heightDelta * verticalSign / 2 : 0;
          item.data.boxWidth = Math.round(newWidth);
          item.data.boxHeight = Math.round(newHeight);
          item.marker.setLatLng(map.containerPointToLatLng(L.point(startPoint.x + centerShiftX, startPoint.y + centerShiftY)));
          const ll = item.marker.getLatLng();
          item.data.lat = ll.lat;
          item.data.lng = ll.lng;
          textEditBoxWidth.value = item.data.boxWidth;
          textEditBoxWidthValue.textContent = item.data.boxWidth;
          textEditBoxHeight.value = item.data.boxHeight;
          textEditBoxHeightValue.textContent = item.data.boxHeight;
          refreshTextMarker(item, true);
        };

        const onEnd = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onEnd);
          window.removeEventListener("pointercancel", onEnd);
          if (item.marker.dragging) item.marker.dragging.enable();
          if (wasMapDragging) map.dragging.enable();
          refreshTextMarker(item, true);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onEnd, { once:true });
        window.addEventListener("pointercancel", onEnd, { once:true });
      });
    });
  }

  function refreshTextMarker(item, selected = selectedTextItem === item) {
    if (!item || !item.marker || !item.data) return;
    const ll = item.marker.getLatLng();
    item.marker.setIcon(createTextIcon(item.data, selected));
    item.marker.setLatLng(ll);
    requestAnimationFrame(() => {
      applyTextStylesToRenderedElement(item);
      bindTextResizeHandles(item);
    });
  }

  let textEditSnapshot = null;

  function openTextEdit(item) {
    if (selectedTextItem && selectedTextItem !== item) refreshTextMarker(selectedTextItem, false);
    selectedTextItem = item;
    textEditSnapshot = { ...item.data, lat:item.marker.getLatLng().lat, lng:item.marker.getLatLng().lng };
    syncTextEditControlsFromData(item.data);
    textEditPanel.hidden = false;
    refreshTextMarker(item, true);
  }

  function applyTextEditPreview() {
    if (!selectedTextItem) return;
    Object.assign(selectedTextItem.data, readTextEditControls());
    refreshTextMarker(selectedTextItem, true);
    // range操作中も、再生成後の実DOMへ直接書式を反映する。
    requestAnimationFrame(() => applyTextStylesToRenderedElement(selectedTextItem));
  }

  function closeTextEditor({ revert = false } = {}) {
    if (!selectedTextItem) {
      textEditPanel.hidden = true;
      return;
    }
    if (revert && textEditSnapshot) {
      Object.assign(selectedTextItem.data, textEditSnapshot);
      selectedTextItem.marker.setLatLng([textEditSnapshot.lat, textEditSnapshot.lng]);
    }
    refreshTextMarker(selectedTextItem, false);
    selectedTextItem = null;
    textEditSnapshot = null;
    textEditPanel.hidden = true;
  }

  function addTextItem(data) {
    if (!data || !data.text || !Number.isFinite(Number(data.lat)) || !Number.isFinite(Number(data.lng))) return null;
    const normalized = { id: data.id || `text_${Date.now()}_${Math.random().toString(16).slice(2)}`, text: String(data.text), lat:Number(data.lat), lng:Number(data.lng), color:data.color||"#e60000", backgroundEnabled:data.backgroundEnabled!==false, backgroundColor:data.backgroundColor||"#ffffff", backgroundOpacity:Number.isFinite(Number(data.backgroundOpacity))?Math.max(0,Math.min(1,Number(data.backgroundOpacity))):1, fontFamily:data.fontFamily||"sans-serif", fontSize:Math.max(12,Math.min(96,Number(data.fontSize||28))), bold:data.bold!==false, orientation:data.orientation === "vertical" ? "vertical" : "horizontal", boxWidth:Math.max(60,Math.min(900,Number(data.boxWidth||240))), boxHeight:Math.max(30,Math.min(600,Number(data.boxHeight||80))), visible:data.visible!==false };
    const marker = L.marker([normalized.lat, normalized.lng], { icon:createTextIcon(normalized), draggable:true, keyboard:false }).addTo(textLayer);
    const item = { id:normalized.id, data:normalized, marker };
    marker.on("dragend", () => { const ll=marker.getLatLng(); normalized.lat=ll.lat; normalized.lng=ll.lng; });
    marker.on("click", ev => { if (ev.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent); openTextEdit(item); });
    texts.push(item);
    applyTextLayerFilter();
    return item;
  }

  function serializeTexts() { return texts.map(item => ({ ...item.data, lat:item.marker.getLatLng().lat, lng:item.marker.getLatLng().lng })); }
  function restoreTexts(list) { textLayer.clearLayers(); texts=[]; (Array.isArray(list)?list:[]).forEach(addTextItem); applyTextLayerFilter(); }

  function updateDrawStatus() {
    const typeLabel = {
      none: "未選択",
      line: "直線",
      polyline: "折れ線",
      rectangle: "四角形",
      circle: "円",
      arrow: "矢印",
      freehand: "フリーハンド",
      text: "テキスト"
    }[drawSettings.type] || "未選択";
 
    const styleLabel = {
      solid: "実線",
      dash: "破線",
      dot: "点線"
    }[drawSettings.style] || "実線";
 
    const fillLabel = drawSettings.fillMode === "semi" ? "塗りつぶし半透明" : "塗りつぶしなし";
 
    drawStatusText.textContent =
      `${typeLabel}・色${drawSettings.color}・太さ${drawSettings.weight}・${styleLabel}・透明度${Math.round(drawSettings.opacity * 100)}%・${fillLabel}`;
  }
 
  function syncTextToolVisibility() {
    const isNone = drawSettings.type === "none";
    const isText = drawSettings.type === "text";
    if (shapeToolSettings) shapeToolSettings.hidden = isNone || isText;
    if (shapeManagementSettings) shapeManagementSettings.hidden = isNone || isText;
    if (textToolSettings) textToolSettings.hidden = !isText;
  }

  drawType.addEventListener("change", () => {
    drawSettings.type = drawType.value;
    resetDrawingState();
    syncTextToolVisibility();
 
    if (drawSettings.type === "polyline") {
      map.doubleClickZoom.disable();
    } else {
      map.doubleClickZoom.enable();
    }
 
    updateDrawStatus();
  });

  syncTextToolVisibility();
 
  if (textBackgroundOpacityInput) textBackgroundOpacityInput.addEventListener("input", () => { textBackgroundOpacityValue.textContent = textBackgroundOpacityInput.value; });
  if (textFontSizeInput) textFontSizeInput.addEventListener("input", () => { textFontSizeValue.textContent = textFontSizeInput.value; });
  if (textBoxWidthInput) textBoxWidthInput.addEventListener("input", () => { textBoxWidthValue.textContent = textBoxWidthInput.value; });
  if (textBoxHeightInput) textBoxHeightInput.addEventListener("input", () => { textBoxHeightValue.textContent = textBoxHeightInput.value; });

  const handleTextEditControlChange = () => {
    textEditBackgroundOpacityValue.textContent = textEditBackgroundOpacity.value;
    textEditFontSizeValue.textContent = textEditFontSize.value;
    textEditBoxWidthValue.textContent = textEditBoxWidth.value;
    textEditBoxHeightValue.textContent = textEditBoxHeight.value;
    applyTextEditPreview();
  };

  [textEditContent, textEditColor, textEditBackgroundColor, textEditBackgroundOpacity, textEditFontSize, textEditBoxWidth, textEditBoxHeight]
    .filter(Boolean)
    .forEach(control => {
      control.addEventListener("input", handleTextEditControlChange);
      control.addEventListener("change", handleTextEditControlChange);
    });

  [textEditBackgroundEnabled, textEditFontFamily, textEditBold, textEditOrientation]
    .filter(Boolean)
    .forEach(control => control.addEventListener("change", handleTextEditControlChange));

  if (clearTextsBtn) clearTextsBtn.addEventListener("click", () => { if (!texts.length) return; if (!confirm("配置したテキストをすべて削除しますか？")) return; textLayer.clearLayers(); texts=[]; applyTextLayerFilter(); selectedTextItem=null; textEditSnapshot=null; textEditPanel.hidden=true; });
  if (saveTextEdit) saveTextEdit.addEventListener("click", () => {
    if (!selectedTextItem) return;
    const text = textEditContent.value.trim();
    if (!text) return alert("テキストを入力してください。");
    Object.assign(selectedTextItem.data, readTextEditControls(), { text });
    closeTextEditor({ revert:false });
  });
  if (deleteTextEdit) deleteTextEdit.addEventListener("click", () => { if (!selectedTextItem) return; const deleting=selectedTextItem; selectedTextItem=null; textEditSnapshot=null; textLayer.removeLayer(deleting.marker); texts=texts.filter(x=>x!==deleting); applyTextLayerFilter(); textEditPanel.hidden=true; });
  if (closeTextEdit) closeTextEdit.addEventListener("click", () => closeTextEditor({ revert:true }));

  colorPresets.forEach(btn => {
    btn.addEventListener("click", () => {
      colorPresets.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      drawSettings.color = btn.dataset.color;
      drawColor.value = drawSettings.color;
      updateDrawStatus();
    });
  });
 
  drawColor.addEventListener("input", () => {
    drawSettings.color = drawColor.value;
    colorPresets.forEach(b => b.classList.remove("active"));
    updateDrawStatus();
  });
 
  lineWeight.addEventListener("input", () => {
    drawSettings.weight = parseInt(lineWeight.value, 10);
    lineWeightValue.textContent = drawSettings.weight;
    updateDrawStatus();
  });
 
  lineStyle.addEventListener("change", () => {
    drawSettings.style = lineStyle.value;
    updateDrawStatus();
  });
 
  lineOpacity.addEventListener("input", () => {
    drawSettings.opacity = parseInt(lineOpacity.value, 10) / 100;
    lineOpacityValue.textContent = lineOpacity.value;
    updateDrawStatus();
  });
 
  fillMode.addEventListener("change", () => {
    drawSettings.fillMode = fillMode.value;
    updateDrawStatus();
  });
 
  clearDrawingsBtn.addEventListener("click", () => {
    const result = confirm("描画図形をすべて削除しますか？");
    if (!result) return;
 
    drawingLayer.clearLayers();
    drawings = [];
    session.gridFillSources = [];
    gridFillUndoData = null; gridFillUndoSources = null;
    renderGridFillLegend();
    applyDrawingLayerFilter();
    selectedShape = null;
    shapeEditPanel.style.display = "none";
    resetDrawingState();
  });
 
  shapeEditWeight.addEventListener("input", () => {
    shapeEditWeightValue.textContent = shapeEditWeight.value;
  });
 
  shapeEditOpacity.addEventListener("input", () => {
    shapeEditOpacityValue.textContent = shapeEditOpacity.value;
  });
 
  if (saveShapeGeometryEdit) saveShapeGeometryEdit.addEventListener("click", () => finishShapeGeometryEditing(true));
  if (cancelShapeGeometryEdit) cancelShapeGeometryEdit.addEventListener("click", cancelShapeGeometryEditing);

  copyShapeEdit.addEventListener("click", copySelectedShape);
 
  duplicateShapeEdit.addEventListener("click", duplicateSelectedShape);
 
  saveShapeEdit.addEventListener("click", () => {
    if (!selectedShape || !selectedShape._fireGridMeta) return;
    if (shapeGeometryEditState) {
      clearShapeGeometryHandles();
      shapeGeometryEditState = null;
      if (shapeGeometryEditActions) shapeGeometryEditActions.style.display = "none";
    }
 
    const meta = selectedShape._fireGridMeta;
    meta.color = shapeEditColor.value;
    meta.weight = parseInt(shapeEditWeight.value, 10);
    meta.style = shapeEditStyle.value;
    meta.opacity = parseInt(shapeEditOpacity.value, 10) / 100;
    meta.fillMode = shapeEditFillMode.value;
 
    applyStyleToLayer(selectedShape, meta);
 
    const item = drawings.find(d => d.layer === selectedShape);
    if (item) item.meta = meta;
 
    shapeEditPanel.style.display = "none";
    clearSelectedShapeStyle();
  });
 
  deleteShapeEdit.addEventListener("click", () => {
    if (!selectedShape) return;
 
    const result = confirm("この図形を削除しますか？");
    if (!result) return;
 
    if (shapeGeometryEditState) {
      clearShapeGeometryHandles();
      shapeGeometryEditState = null;
      if (shapeGeometryEditActions) shapeGeometryEditActions.style.display = "none";
    }
    drawingLayer.removeLayer(selectedShape);
    drawings = drawings.filter(d => d.layer !== selectedShape);
    applyDrawingLayerFilter();
    selectedShape = null;
    shapeEditPanel.style.display = "none";
  });
 
  closeShapeEdit.addEventListener("click", () => {
    if (shapeGeometryEditState) cancelShapeGeometryEditing(false);
    shapeEditPanel.style.display = "none";
    clearSelectedShapeStyle();
  });

  if (measureEditOpacity) {
    measureEditOpacity.addEventListener("input", () => {
      if (measureEditOpacityValue) measureEditOpacityValue.textContent = measureEditOpacity.value;
    });
  }

  if (measureEditWeight) {
    measureEditWeight.addEventListener("input", () => {
      if (measureEditWeightValue) measureEditWeightValue.textContent = measureEditWeight.value;
    });
  }

  if (startMeasureVertexEdit) {
    startMeasureVertexEdit.addEventListener("click", () => {
      if (!selectedMeasurement) return;
      beginMeasurementVertexEdit(selectedMeasurement);
    });
  }

  if (addMeasureVertexMode) {
    addMeasureVertexMode.addEventListener("click", () => {
      if (!measurementVertexEditState) return;
      setMeasurementVertexDeleteMode(false);
    });
  }

  if (deleteMeasureVertexMode) {
    deleteMeasureVertexMode.addEventListener("click", () => {
      if (!measurementVertexEditState) return;
      setMeasurementVertexDeleteMode(!measurementVertexEditState.deleteMode);
    });
  }

  if (saveMeasureVertexEdit) {
    saveMeasureVertexEdit.addEventListener("click", () => {
      saveMeasurementVertexEdit();
    });
  }

  if (cancelMeasureVertexEdit) {
    cancelMeasureVertexEdit.addEventListener("click", () => {
      cancelMeasurementVertexEdit(true);
    });
  }

  if (saveMeasureEdit) {
    saveMeasureEdit.addEventListener("click", () => {
      if (!selectedMeasurement) return;
      if (subtractDrawing) { alert("減算区域を確定またはEscで中止してください。"); return; }
      if (measurementVertexEditState?.measurement === selectedMeasurement) saveMeasurementVertexEdit();
      selectedMeasurement.name = (measureEditName?.value || "").trim() || "名称未設定";
      selectedMeasurement.style = {
        ...selectedMeasurement.style,
        lineColor: measureEditLineColor?.value || selectedMeasurement.style.lineColor,
        fillColor: measureEditFillColor?.value || selectedMeasurement.style.fillColor,
        opacity: Number(measureEditOpacity?.value || 25) / 100,
        weight: Number(measureEditWeight?.value || 4)
      };
      applyMeasurementStyle(selectedMeasurement);
      refreshMeasurementStats(selectedMeasurement);
      renderMeasureList();
      applyMeasurementLayerFilter();
      if (measureEditPanel) measureEditPanel.style.display = "none";
      clearSelectedMeasurementStyle();
    });
  }

  if (deleteMeasureEdit) {
    deleteMeasureEdit.addEventListener("click", () => {
      if (!selectedMeasurement) return;
      const targetId = selectedMeasurement.id;
      const result = confirm("この計測図形を削除しますか？");
      if (!result) return;
      if (measurementVertexEditState?.measurement === selectedMeasurement) {
        clearMeasurementVertexHandles();
        measurementVertexEditState = null;
        setMeasurementVertexActionState(false);
      }
      deleteMeasurement(targetId);
    });
  }

  if (closeMeasureEdit) {
    closeMeasureEdit.addEventListener("click", () => {
      cancelSubtractDrawing();
      if (measurementVertexEditState) cancelMeasurementVertexEdit(true);
      if (measureEditPanel) measureEditPanel.style.display = "none";
      clearSelectedMeasurementStyle();
    });
  }
 
  updateDrawStatus();
 
  function searchGrid() {
    const value = gridSearchInput.value.trim().toUpperCase();
 
    if (!value) {
      alert("グリッド番号を入力してください。");
      return;
    }
 
    const match = value.match(/^([A-Z]+)\s*-\s*(\d+)$/);
    if (!match) {
      alert("グリッド番号は A-3 のように入力してください。");
      return;
    }
 
    const info = getGridInfo();
    if (!info) {
      alert("グリッド情報がありません。");
      return;
    }
 
    const colIndex = getColumnIndex(match[1]);
    const rowIndex = parseInt(match[2], 10) - 1;
    const colCount = Math.round((info.eastLine - info.westLine) / info.lngStep);
    const rowCount = Math.round((info.northLine - info.southLine) / info.latStep);
 
    if (colIndex < 0 || rowIndex < 0 || colIndex >= colCount || rowIndex >= rowCount) {
      alert("指定されたグリッド番号は表示範囲外です。");
      return;
    }
 
    const west = info.westLine + info.lngStep * colIndex;
    const east = info.westLine + info.lngStep * (colIndex + 1);
    const north = info.northLine - info.latStep * rowIndex;
    const south = info.northLine - info.latStep * (rowIndex + 1);
    const bounds = L.latLngBounds([south, west], [north, east]);
 
    map.fitBounds(bounds, { padding: [80, 80], animate: true });
    searchHighlightLayer.clearLayers();
 
    const rect = L.rectangle(bounds, {
      color: "#facc15",
      weight: 4,
      opacity: 1,
      fillColor: "#facc15",
      fillOpacity: 0.28,
      className: "gridHighlight"
    }).addTo(searchHighlightLayer);
 
    rect.bindPopup(`検索結果：${match[1]}-${rowIndex + 1}`).openPopup();
    setTimeout(() => searchHighlightLayer.clearLayers(), 5000);
  }
 
  function createBlinkMarker(latlng, layer, colorClass, popupHtml, duration) {
    layer.clearLayers();
 
    const blinkIcon = L.divIcon({
      className: "",
      html: `<div class="blinkMarker ${colorClass || ""}"></div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });
 
    const marker = L.marker(latlng, { icon: blinkIcon }).addTo(layer);
    if (popupHtml) marker.bindPopup(popupHtml).openPopup();
    setTimeout(() => { if (layer.hasLayer(marker)) layer.removeLayer(marker); }, duration || 7000);
    return marker;
  }
 
  function searchCoordinate() {
    let parsed = null;

    if (coordinateSearchMode === "dms") {
      const lat = parseMaskedDmsInput(coordLatDmsInput, "lat");
      const lng = parseMaskedDmsInput(coordLngDmsInput, "lng");
      if (Number.isFinite(lat) && Number.isFinite(lng)) parsed = { lat, lng };
      if (!parsed) {
        alert("度分秒の入力を確認してください。\n緯度は8桁（00度00分00.00秒）、経度は9桁（000度00分00.00秒）で入力してください。\n分・秒は00～59の範囲です。");
        return;
      }
    } else {
      const latText = String(coordLatDecimalInput?.value || "").trim();
      const lngText = String(coordLngDecimalInput?.value || "").trim();
      if (!latText || !lngText) {
        alert("緯度と経度を入力してください。");
        return;
      }
      const lat = parseSingleCoordinate(latText, "lat");
      const lng = parseSingleCoordinate(lngText, "lng");
      if (Number.isFinite(lat) && Number.isFinite(lng)) parsed = { lat, lng };
      if (!parsed) {
        alert("10進法の座標を確認してください。\n例：緯度 39.070094、経度 141.709600");
        return;
      }
    }
 
    const { lat, lng } = parsed;
 
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      alert("緯度・経度の範囲が正しくありません。");
      return;
    }
 
    const latlng = L.latLng(lat, lng);
 
    if (fixedBounds && !fixedBounds.contains(latlng)) {
      const result = confirm("この座標は確定範囲外です。移動しますか？");
      if (!result) return;
    }
 
    map.setView(latlng, Math.max(map.getZoom(), 16), { animate: true });
 
    createBlinkMarker(
      latlng,
      coordSearchLayer,
      "",
      `座標検索<br>緯度：${formatCoordinateValue(lat, "lat")}<br>経度：${formatCoordinateValue(lng, "lng")}`,
      7000
    );
  }


  function normalizeAddressSearchText(value) {
    return String(value || "").normalize("NFKC").toLowerCase().replace(/[\s　・,，.。\-ー―‐]/g, "");
  }

  function addressSearchScore(keyword, label) {
    const q = normalizeAddressSearchText(keyword);
    const t = normalizeAddressSearchText(label);
    if (!q || !t) return 0;
    if (t === q) return 1000;
    if (t.startsWith(q)) return 800 - Math.min(200, t.length - q.length);
    if (t.includes(q)) return 600 - Math.min(200, t.length - q.length);
    return String(keyword).normalize("NFKC").split(/[\s　]+/).filter(Boolean)
      .reduce((score, part) => score + (t.includes(normalizeAddressSearchText(part)) ? 80 : 0), 0);
  }

  async function fetchAddressCandidates(keyword) {
    const candidates = [];
    try {
      const osmUrl = "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=jp&limit=5&addressdetails=1&accept-language=ja&q=" + encodeURIComponent(keyword);
      const response = await fetch(osmUrl, { headers: { "Accept": "application/json" } });
      if (response.ok) {
        const rows = await response.json();
        (Array.isArray(rows) ? rows : []).forEach(row => {
          const lat = Number(row.lat);
          const lng = Number(row.lon);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            candidates.push({ lat, lng, label: row.display_name || row.name || keyword, source: "OpenStreetMap" });
          }
        });
      }
    } catch (error) {
      console.warn("OpenStreetMap名称検索に失敗しました。", error);
    }

    try {
      const gsiUrl = "https://msearch.gsi.go.jp/address-search/AddressSearch?q=" + encodeURIComponent(keyword);
      const response = await fetch(gsiUrl);
      if (response.ok) {
        const rows = await response.json();
        (Array.isArray(rows) ? rows : []).slice(0, 5).forEach(row => {
          const coordinates = row?.geometry?.coordinates;
          const lng = Number(coordinates?.[0]);
          const lat = Number(coordinates?.[1]);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            candidates.push({ lat, lng, label: row?.properties?.title || keyword, source: "国土地理院" });
          }
        });
      }
    } catch (error) {
      console.warn("国土地理院住所検索に失敗しました。", error);
    }

    const unique = [];
    const seen = new Set();
    candidates
      .sort((a, b) => addressSearchScore(keyword, b.label) - addressSearchScore(keyword, a.label))
      .forEach(item => {
        const key = `${item.lat.toFixed(5)},${item.lng.toFixed(5)}`;
        if (seen.has(key)) return;
        seen.add(key);
        unique.push(item);
      });
    return unique.slice(0, 8);
  }

  function chooseAddressCandidate(keyword, candidates) {
    if (candidates.length === 1) return candidates[0];
    const lines = candidates.map((item, index) => `${index + 1}：${item.label}\n　検索元：${item.source}`);
    const answer = prompt(`「${keyword}」の検索候補です。\n移動する候補番号を入力してください。\n\n${lines.join("\n\n")}`, "1");
    if (answer === null) return null;
    const index = Number(String(answer).trim()) - 1;
    if (!Number.isInteger(index) || !candidates[index]) {
      alert("候補番号が正しくありません。地図は移動していません。");
      return null;
    }
    return candidates[index];
  }

  async function searchAddress() {
    const value = addressSearchInput ? addressSearchInput.value.trim() : "";

    if (!value) {
      alert("地名・施設名・住所を入力してください。");
      return;
    }

    try {
      const candidates = await fetchAddressCandidates(value);
      if (candidates.length === 0) {
        alert("検索結果が見つかりませんでした。住所を詳しく入力するか、座標検索を使用してください。");
        return;
      }

      const selected = chooseAddressCandidate(value, candidates);
      if (!selected) return;
      const latlng = L.latLng(selected.lat, selected.lng);

      if (fixedBounds && !fixedBounds.contains(latlng)) {
        const result = confirm("選択した場所は確定範囲外です。移動しますか？");
        if (!result) return;
      }

      map.setView(latlng, Math.max(map.getZoom(), 16), { animate: true });
      createBlinkMarker(
        latlng,
        coordSearchLayer,
        "blue",
        `名称・住所検索<br>${escapeHtml(selected.label)}<br>検索元：${escapeHtml(selected.source)}<br>緯度：${formatCoordinateValue(selected.lat, "lat")}<br>経度：${formatCoordinateValue(selected.lng, "lng")}`,
        5000
      );
    } catch (error) {
      console.warn("名称・住所検索に失敗しました。", error);
      alert("名称・住所検索に失敗しました。通信状況を確認してください。");
    }
  }
  
   function searchIncident() {
    const keyword = incidentSearchInput.value.trim();
 
    if (!keyword) {
      alert("災害番号を入力してください。");
      return;
    }
 
    const normalizedKeyword = keyword.replace(/\s+/g, "").toLowerCase();
 
    const foundPin = pins.find(pin => {
      const no = (pin.data.incidentNo || "").replace(/\s+/g, "").toLowerCase();
      return no === normalizedKeyword;
    });
 
    if (!foundPin) {
      alert("該当する災害番号のピンが見つかりませんでした。");
      return;
    }
 
    const latlng = foundPin.getLatLng();
 
    map.setView(latlng, Math.max(map.getZoom(), 17), { animate: true });
    foundPin.openTooltip();
    window.setTimeout(() => foundPin.closeTooltip(), 3500);
 
    createBlinkMarker(
      latlng,
      incidentSearchLayer,
      "blue",
      `災害番号検索<br>${foundPin.data.incidentNo || "-"}`,
      7000
    );
  }
 
  gridSearchBtn.addEventListener("click", searchGrid);
  coordSearchBtn.addEventListener("click", searchCoordinate);
  if (addressSearchBtn) addressSearchBtn.addEventListener("click", searchAddress);
  incidentSearchBtn.addEventListener("click", searchIncident);
 
  gridSearchInput.addEventListener("keydown", e => {
    if (e.key === "Enter") searchGrid();
  });
 
  if (coordSearchInput) {
    coordSearchInput.addEventListener("keydown", e => {
      if (e.key === "Enter") searchCoordinate();
    });
  }
 
  if (addressSearchInput) {
    addressSearchInput.addEventListener("keydown", e => {
      if (e.key === "Enter") searchAddress();
    });
  }
 
  incidentSearchInput.addEventListener("keydown", e => {
    if (e.key === "Enter") searchIncident();
  });
 
  map.on("zoomend moveend", () => {
    drawGridLines();
    drawGridOverlay();
    refreshAllMeasurementStats();
    hidePinContextMenu();
    hideHistoryContextMenu();
  });
 
  window.addEventListener("resize", () => {
    setTimeout(() => {
      map.invalidateSize();
      drawGridLines();
      drawGridOverlay();
    }, 100);
  });
 
  const pinColors = {
    fire: "#e60000",
    rescue: "#ff7a00",
    emergency: "#0066ff",
    other: "#16a34a",
    completed: "#000000"
  };
 
  const pinLabels = {
    fire: "火災",
    rescue: "救助",
    emergency: "救急",
    other: "その他"
  };

  const pinGlowRgb = {
    fire: "230,0,0",
    rescue: "255,122,0",
    emergency: "0,102,255",
    other: "22,163,74"
  };
 
  function normalizePinType(type) {
    return pinLabels[type] ? type : "fire";
  }
 
  function findPinById(id) {
    return pins.find(pin => pin.data.id === id) || null;
  }
 
  function getPinDisplayNumber(pinOrData) {
    const data = pinOrData && pinOrData.data ? pinOrData.data : pinOrData;
    if (!data) return "";
 
    const index = pins.findIndex(pin => pin && pin.data && pin.data.id === data.id);
    if (index >= 0) return String(index + 1);
 
    return String(pins.length + 1);
  }
 
  function getPinActivityStatus(data) {
    if (data?.completed) return "completed";
    return String(data?.units || "").trim() ? "active" : "unassigned";
  }

  function getPinStatusBorderColor(data) {
    return "#ffffff";
  }

  function createIcon(type, completed = false, number = "", units = "") {
    const normalizedType = normalizePinType(type);
    const data = { type: normalizedType, completed, units };
    const color = completed ? pinColors.completed : (pinColors[normalizedType] || pinColors.fire);
    const borderColor = getPinStatusBorderColor(data);
    const label = String(number || "");
    const fontSize = label.length >= 3 ? 9 : (label.length >= 2 ? 10 : 12);
 
    const statusClass = getPinActivityStatus(data) === "completed"
      ? "pinStatusCompleted"
      : (getPinActivityStatus(data) === "active" ? "pinStatusActive" : "pinStatusUnassigned");

    return L.divIcon({
      className: `numberedPinIcon ${completed ? "completedPinIcon " : ""}${statusClass}`.trim(),
      html: `
        <div class="numberedPinMarker" style="background:${color};border-color:${borderColor};font-size:${fontSize}px;--pin-glow-rgb:${pinGlowRgb[normalizedType] || pinGlowRgb.fire};">
          ${escapeHtml(label)}
        </div>
      `,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      popupAnchor: [0, -14]
    });
  }
 
  function makePopup(data) {
    const safe = value => escapeHtml(String(value ?? "-"));
    const statusText = data.completed ? '<div class="pinInfoStatus">【活動完了】</div>' : "";
    const attachmentText = data.attachmentName
      ? `<div class="pinInfoRow pinInfoWrap">添付：${safe(data.attachmentName)}</div>`
      : "";
    const safeAttachmentDataUrl = getSafeImageDataUrl(data.attachmentDataUrl);
    const imageHtml = safeAttachmentDataUrl
      ? `<div class="pinInfoImage"><img src="${escapeAttr(safeAttachmentDataUrl)}" alt="添付画像"></div>`
      : "";

    return `
      <div class="pinInfoContent">
        ${statusText}
        <div class="pinInfoTitle">${safe(pinLabels[normalizePinType(data.type)] || "火災")}</div>
        <div class="pinInfoRow pinInfoNoWrap">覚知日時：${safe(data.awarenessLabel || "-")}</div>
        <div class="pinInfoRow pinInfoNoWrap">完了日時：${safe(data.completedLabel || "-")}</div>
        <div class="pinInfoRow pinInfoNoWrap">座標：${safe(formatLatLngPair(data.lat, data.lng))}</div>
        <div class="pinInfoRow pinInfoNoWrap">グリッド番号：${safe(data.gridNo || "-")}</div>
        <div class="pinInfoRow pinInfoNoWrap">災害番号：${safe(data.incidentNo || "-")}</div>
        <div class="pinInfoRow pinInfoWrap">災害地区：${safe(data.disasterArea || "-")}</div>
        <div class="pinInfoRow pinInfoWrap">概要：${safe(data.summary || "-")}</div>
        <div class="pinInfoRow pinInfoWrap">出動部隊：${safe(data.units || "-")}</div>
        <div class="pinInfoRow pinInfoNoWrap">傷病者人数：${safe(data.injured || 0)}</div>
        ${attachmentText}
        ${imageHtml}
      </div>
    `;
  }
 
  function refreshPin(pin) {
    if (!pin) return;
    pin.setIcon(createIcon(pin.data.type, pin.data.completed, getPinDisplayNumber(pin), pin.data.units));
    pin.unbindPopup();
    pin.unbindTooltip();
    pin.bindTooltip(makePopup(pin.data), {
      pane: "pinInfoPane",
      className: "pinInfoTooltip",
      direction: "top",
      offset: [0, -14],
      opacity: 1,
      sticky: false,
      interactive: false
    });
    // 第2段階: 種別・活動状態の現在の絞り込みを、作成／編集／完了直後にも適用する。
    if (typeof applyPinLayerFilter === "function") applyPinLayerFilter();
  }
 
  function openEditPanel(pin, options = {}) {
    selectedPin = pin;
    resetPinCoordinateEdit();
    const data = pin.data;
    pendingAttachment = null;
 
    data.type = normalizePinType(data.type);
    pinType.value = data.type;
    updatePinLatLngField(data);
    refreshPinMgrs10(pin);
    gridNo.value = data.gridNo || "";
    incidentNo.value = data.incidentNo || "";
    disasterArea.value = data.disasterArea || "";
    summary.value = data.summary || "";
    editVehicleSelection = cloneAssignedVehicles(data.assignedVehicles);
    units.value = data.freeUnits != null ? data.freeUnits : (editVehicleSelection.length ? "" : (data.units || ""));
    renderSelectedVehiclesSummary(editVehicleSelection);
    injuredCount.value = data.injured || 0;
    attachment.value = "";
 
    attachmentInfo.textContent = data.attachmentName ? "添付済み：" + data.attachmentName : "添付なし";
    if (removeAttachmentBtn) removeAttachmentBtn.style.display = data.attachmentDataUrl ? "block" : "none";
 
    const safeAttachmentDataUrl = getSafeImageDataUrl(data.attachmentDataUrl);
    if (safeAttachmentDataUrl) {
      attachmentPreview.src = safeAttachmentDataUrl;
      attachmentPreview.style.display = "block";
    } else {
      attachmentPreview.removeAttribute("src");
      attachmentPreview.style.display = "none";
    }
 
    editPanel.style.display = "block";

    // 新規ピン作成時は日本語入力欄へフォーカスを戻す。
    // ブラウザからIME自体を強制ONにはできないため、地図クリック後に
    // 日本語テキスト入力コンテキストへ速やかに復帰させる。
    if (options.focusJapaneseInput && disasterArea) {
      window.requestAnimationFrame(() => {
        try { disasterArea.focus({ preventScroll: true }); }
        catch (_) { disasterArea.focus(); }
      });
    }
  }
 
  function showPinContextMenu(pin, originalEvent) {
    contextTargetPin = pin;
    pinContextMenu.style.left = originalEvent.clientX + "px";
    pinContextMenu.style.top = originalEvent.clientY + "px";
    pinContextMenu.style.display = "block";
    hideHistoryContextMenu();
  }
 
  function hidePinContextMenu() {
    pinContextMenu.style.display = "none";
    contextTargetPin = null;
  }
 
  function showHistoryContextMenu(item, event) {
    selectedHistoryItem = item;
    historyContextMenu.style.left = event.clientX + "px";
    historyContextMenu.style.top = event.clientY + "px";
    historyContextMenu.style.display = "block";
    hidePinContextMenu();
  }
 
  function hideHistoryContextMenu() {
    historyContextMenu.style.display = "none";
    selectedHistoryItem = null;
  }
 
  function makeHistoryItemFromPin(pin) {
    const status = getPinActivityStatus(pin.data);
    const baseTimestamp = status === "completed"
      ? (pin.data.completedTimestamp || pin.data.awarenessTimestamp || Date.now())
      : (pin.data.awarenessTimestamp || Date.now());
    const statusLabels = { unassigned: "未対応", active: "活動中", completed: "活動完了" };
    return {
      id: pin.data.id,
      dateKey: getDateKeyFromTimestamp(baseTimestamp),
      dateLabel: getDateLabelFromTimestamp(baseTimestamp),
      status,
      statusLabel: statusLabels[status] || "未対応",
      completed: !!pin.data.completed,
      type: normalizePinType(pin.data.type),
      typeLabel: pinLabels[normalizePinType(pin.data.type)] || "火災",
      awarenessTimestamp: pin.data.awarenessTimestamp,
      awarenessLabel: pin.data.awarenessLabel,
      completedTimestamp: pin.data.completedTimestamp,
      completedLabel: pin.data.completedLabel,
      pinNo: getPinDisplayNumber(pin),
      gridNo: pin.data.gridNo,
      lat: pin.data.lat,
      lng: pin.data.lng,
      incidentNo: pin.data.incidentNo,
      disasterArea: pin.data.disasterArea,
      summary: pin.data.summary,
      units: pin.data.units,
      freeUnits: pin.data.freeUnits || "",
      assignedVehicles: cloneAssignedVehicles(pin.data.assignedVehicles),
      injured: pin.data.injured
    };
  }
 
  function updateHistoryItemFromPin(pin) {
    let item = activityHistory.find(h => h.id === pin.data.id);
    if (!item) {
      item = makeHistoryItemFromPin(pin);
      activityHistory.push(item);
      return item;
    }
 
    item.type = pin.data.type;
    item.typeLabel = pinLabels[pin.data.type] || "未分類";
    item.awarenessLabel = pin.data.awarenessLabel;
    item.completedLabel = pin.data.completedLabel;
    item.pinNo = getPinDisplayNumber(pin);
    item.gridNo = pin.data.gridNo;
    item.lat = pin.data.lat;
    item.lng = pin.data.lng;
    item.incidentNo = pin.data.incidentNo;
    item.disasterArea = pin.data.disasterArea;
    item.summary = pin.data.summary;
    item.units = pin.data.units;
    item.freeUnits = pin.data.freeUnits || "";
    item.assignedVehicles = cloneAssignedVehicles(pin.data.assignedVehicles);
    item.injured = pin.data.injured;
    item.completed = !!pin.data.completed;
    item.status = getPinActivityStatus(pin.data);
    item.statusLabel = ({ unassigned: "未対応", active: "活動中", completed: "活動完了" })[item.status] || "未対応";
    return item;
  }

  function getHistoryPinNo(item) {
    if (!item) return "-";
    const pin = findPinById(item.id);
    if (pin) return getPinDisplayNumber(pin);
    return item.pinNo || "-";
  }

  function getHistorySortTimestamp(item) {
    const completed = Number(item && item.completedTimestamp);
    if (Number.isFinite(completed) && completed > 0) return completed;

    const awareness = Number(item && item.awarenessTimestamp);
    if (Number.isFinite(awareness) && awareness > 0) return awareness;

    const pinNo = Number(getHistoryPinNo(item));
    if (Number.isFinite(pinNo) && pinNo > 0) return pinNo;

    return 0;
  }

  function sortActivityHistoryChronological(list) {
    return (Array.isArray(list) ? list : []).slice().sort((a, b) => {
      // Build026.3.1: 活動履歴はピン№の若い順を最優先にする。
      const aNo = Number(getHistoryPinNo(a));
      const bNo = Number(getHistoryPinNo(b));
      const aValid = Number.isFinite(aNo) && aNo > 0;
      const bValid = Number.isFinite(bNo) && bNo > 0;
      if (aValid && bValid && aNo !== bNo) return aNo - bNo;
      if (aValid !== bValid) return aValid ? -1 : 1;

      const timeDiff = getHistorySortTimestamp(a) - getHistorySortTimestamp(b);
      if (timeDiff !== 0) return timeDiff;
      return String(a && a.id || "").localeCompare(String(b && b.id || ""));
    });
  }
 
  function renderActivityHistory() {
    activityHistoryList.innerHTML = "";

    const activityItems = pins.map(makeHistoryItemFromPin);
    if (activityItems.length === 0) {
      activityHistoryList.innerHTML = `<p class="emptyHistory">活動情報はありません。</p>`;
      return;
    }

    const statusOrder = ["unassigned", "active", "completed"];
    const statusLabels = { unassigned: "未対応", active: "活動中", completed: "活動完了" };
    statusOrder.forEach(status => {
      const items = activityItems
        .filter(item => item.status === status)
        .sort((a, b) => Number(a.pinNo || 0) - Number(b.pinNo || 0));
      if (!items.length) return;

      const groupDiv = document.createElement("div");
      groupDiv.className = `historyDateGroup activityStatusGroup status-${status}`;

      const headerBtn = document.createElement("button");
      headerBtn.className = "historyDateHeader";
      headerBtn.type = "button";

      const titleSpan = document.createElement("span");
      titleSpan.className = "historyDateTitle";
      titleSpan.textContent = `${historyStatusExpanded[status] ? "▼" : "▶"} ${statusLabels[status]}`;

      const countSpan = document.createElement("span");
      countSpan.className = "historyDateCount";
      countSpan.textContent = `${items.length}件`;

      headerBtn.appendChild(titleSpan);
      headerBtn.appendChild(countSpan);

      const bodyDiv = document.createElement("div");
      bodyDiv.className = `historyDateBody${historyStatusExpanded[status] ? "" : " collapsed"}`;
      headerBtn.setAttribute("aria-expanded", historyStatusExpanded[status] ? "true" : "false");
      headerBtn.addEventListener("click", () => {
        historyStatusExpanded[status] = !historyStatusExpanded[status];
        bodyDiv.classList.toggle("collapsed", !historyStatusExpanded[status]);
        headerBtn.setAttribute("aria-expanded", historyStatusExpanded[status] ? "true" : "false");
        titleSpan.textContent = `${historyStatusExpanded[status] ? "▼" : "▶"} ${statusLabels[status]}`;
      });

      items.forEach(item => {
        const div = document.createElement("div");
        div.className = `historyItem activityItem status-${item.status}`;
        const coordinateText = (typeof item.lat === "number" && typeof item.lng === "number") ? formatLatLngPair(item.lat, item.lng) : "-";
        const safeHistoryValue = (value, fallback = "-") => {
          const text = String(value ?? "").trim();
          return escapeHtml(text || fallback);
        };
        div.innerHTML = `<b>№${safeHistoryValue(getHistoryPinNo(item), "-")}　${safeHistoryValue(item.typeLabel, "-")}　${safeHistoryValue(item.gridNo, "-")}</b><div class="historyTime">活動状態：${safeHistoryValue(item.statusLabel, "-")}<br>覚知：${safeHistoryValue(item.awarenessLabel, "-")}<br>完了：${safeHistoryValue(item.completedLabel, "-")}</div><div class="historyMeta">座標：${safeHistoryValue(coordinateText, "-")}<br>災害番号：${safeHistoryValue(item.incidentNo, "-")}<br>災害地区：${safeHistoryValue(item.disasterArea, "-")}<br>概要：${safeHistoryValue(item.summary, "-")}<br>出動部隊：${safeHistoryValue(item.units, "未入力")}<br>傷病者人数：${safeHistoryValue(item.injured, "0")}</div>`;
        div.addEventListener("click", e => {
          e.stopPropagation();
          showHistoryContextMenu(item, e);
          cancelHistoryCaseBtn.style.display = item.status === "completed" ? "block" : "none";
        });
        bodyDiv.appendChild(div);
      });

      groupDiv.appendChild(headerBtn);
      groupDiv.appendChild(bodyDiv);
      activityHistoryList.appendChild(groupDiv);
    });
  }
 
  function completePin(pin) {
    if (!pin || pin.data.completed) return;
 
    const completedTimestamp = Date.now();
    pin.data.completed = true;
    pin.data.completedTimestamp = completedTimestamp;
    pin.data.completedLabel = getDateTimeLabelFromTimestamp(completedTimestamp);
 
    updateHistoryItemFromPin(pin);
    refreshPin(pin);
    renderActivityHistory();
    renderVehicleList();
    openToolPanel("historyPanel");
 
    if (selectedPin === pin) {
      editPanel.style.display = "none";
      selectedPin = null;
    }
  }
 
  function deletePin(pin) {
    if (!pin) return;
 
    pinLayer.removeLayer(pin);
    pins = pins.filter(p => p !== pin);
    activityHistory = activityHistory.filter(item => item.id !== pin.data.id);
    pins.forEach(refreshPin);
    applyPinLayerFilter();
    renderActivityHistory();
    renderVehicleList();
 
    if (selectedPin === pin) {
      selectedPin = null;
      editPanel.style.display = "none";
    }
  }
 
  completePinBtn.addEventListener("click", () => {
    completePin(contextTargetPin);
    hidePinContextMenu();
  });
 
  deletePinBtn.addEventListener("click", () => {
    deletePin(contextTargetPin);
    hidePinContextMenu();
  });
 
  cancelPinMenuBtn.addEventListener("click", hidePinContextMenu);
    function openHistoryEditPanel(item) {
    if (!item) return;
 
    editingHistoryItem = item;
    selectedHistoryItem = item;
 
    historyEditType.value = item.type || "fire";
    historyEditAwareness.value = item.awarenessLabel || "";
    historyEditCompleted.value = item.completedLabel || "";
    historyEditGridNo.value = item.gridNo || "";
    historyEditIncidentNo.value = item.incidentNo || "";
    historyEditDisasterArea.value = item.disasterArea || "";
    historyEditSummary.value = item.summary || "";
    historyEditUnits.value = item.units || "";
    historyEditInjured.value = item.injured || 0;
 
    historyEditPanel.style.display = "block";
  }
 
  function saveHistoryEditFunc() {
    const target = editingHistoryItem || selectedHistoryItem;
    if (!target) {
      alert("編集対象の活動情報を確認できませんでした。もう一度、活動一覧から編集を開いてください。");
      return;
    }
 
    const pin = findPinById(target.id);
 
    target.type = normalizePinType(historyEditType.value);
    target.typeLabel = pinLabels[target.type] || "火災";
    target.awarenessLabel = historyEditAwareness.value;
    target.completedLabel = historyEditCompleted.value;
    target.gridNo = historyEditGridNo.value;
    target.incidentNo = historyEditIncidentNo.value;
    target.disasterArea = historyEditDisasterArea.value;
    target.summary = historyEditSummary.value;
    target.units = historyEditUnits.value;
    target.injured = parseInt(historyEditInjured.value, 10) || 0;
 
    if (pin) {
      pin.data.type = target.type;
      pin.data.awarenessLabel = target.awarenessLabel;
      pin.data.completedLabel = target.completedLabel;
      pin.data.gridNo = target.gridNo;
      pin.data.incidentNo = target.incidentNo;
      pin.data.disasterArea = target.disasterArea;
      pin.data.summary = target.summary;
      pin.data.units = target.units;
      pin.data.injured = target.injured;
      refreshPin(pin);
      updateHistoryItemFromPin(pin);
    }
 
    renderActivityHistory();
    historyEditPanel.style.display = "none";
    editingHistoryItem = null;
    hideHistoryContextMenu();
  }
 
  function cancelHistoryCase(item) {
    if (!item) return;
 
    const result = confirm("この事案の活動完了を取り消しますか？\n地図上のピンは活動中の状態に戻ります。");
    if (!result) return;
 
    const pin = findPinById(item.id);
 
    if (pin) {
      pin.data.completed = false;
      pin.data.completedTimestamp = null;
      pin.data.completedLabel = "";
      refreshPin(pin);
    }
 
    activityHistory = activityHistory.filter(h => h.id !== item.id);
    renderActivityHistory();
    hideHistoryContextMenu();
    historyEditPanel.style.display = "none";
  }
 
  editHistoryBtn.addEventListener("click", (e) => {
    if (e) e.stopPropagation();

    // Build026.2: コンテキストメニューを閉じると selectedHistoryItem が解除されるため、
    // 編集対象を一度退避してから編集画面を開く。
    const itemToEdit = selectedHistoryItem;
    hideHistoryContextMenu();
    if (itemToEdit) openHistoryEditPanel(itemToEdit);
  });
 
  cancelHistoryCaseBtn.addEventListener("click", (e) => {
    if (e) e.stopPropagation();
 
    if (selectedHistoryItem) {
      cancelHistoryCase(selectedHistoryItem);
    }
  });
 
  closeHistoryMenuBtn.addEventListener("click", (e) => {
    if (e) e.stopPropagation();
    hideHistoryContextMenu();
  });
 
  saveHistoryEdit.addEventListener("click", saveHistoryEditFunc);
 
  closeHistoryEdit.addEventListener("click", () => {
    historyEditPanel.style.display = "none";
    editingHistoryItem = null;
  });
  
  document.addEventListener("click", e => {
    if (!pinContextMenu.contains(e.target) && !historyContextMenu.contains(e.target)) {
      hidePinContextMenu();
      hideHistoryContextMenu();
    }
  });
 
  function updatePinPositionAfterDrag(pin) {
    if (!pin || !pin.data) return;
    const latlng = pin.getLatLng();
    pin.data.lat = latlng.lat;
    pin.data.lng = latlng.lng;
    pin.data.gridNo = getGridNumber(latlng);

    const historyItem = activityHistory.find(item => item && item.id === pin.data.id);
    if (historyItem) {
      historyItem.lat = latlng.lat;
      historyItem.lng = latlng.lng;
      historyItem.gridNo = pin.data.gridNo;
      renderActivityHistory();
    }

    if (selectedPin === pin && editPanel.style.display !== "none") {
      updatePinLatLngField(pin.data);
      refreshPinMgrs10(pin);
      gridNo.value = pin.data.gridNo || "";
    }

    refreshPin(pin);
  }

  function bindPinInteraction(marker) {
    if (!marker) return;
    let dragged = false;
    marker.on("dragstart", () => {
      dragged = true;
      marker.closeTooltip();
      hidePinContextMenu();
    });
    marker.on("dragend", () => {
      updatePinPositionAfterDrag(marker);
      window.setTimeout(() => { dragged = false; }, 0);
    });
    marker.on("click", () => {
      if (dragged) return;
      if (!marker.data.completed) openEditPanel(marker);
    });
    marker.on("contextmenu", e => {
      if (e.originalEvent) e.originalEvent.preventDefault();
      showPinContextMenu(marker, e.originalEvent);
    });
  }

  function addPin(latlng) {
    const awarenessTimestamp = Date.now();
 
    const data = {
      id: awarenessTimestamp,
      type: "fire",
      lat: latlng.lat,
      lng: latlng.lng,
      gridNo: getGridNumber(latlng),
      incidentNo: "",
      disasterArea: "",
      summary: "",
      units: "",
      freeUnits: "",
      assignedVehicles: [],
      injured: 0,
      attachmentName: "",
      attachmentDataUrl: "",
      completed: false,
      awarenessTimestamp,
      awarenessLabel: getDateTimeLabelFromTimestamp(awarenessTimestamp),
      completedTimestamp: null,
      completedLabel: ""
    };
 
    const marker = L.marker(latlng, { icon: createIcon(data.type, data.completed, pins.length + 1, data.units), draggable: true, keyboard: false }).addTo(pinLayer);
    marker.data = data;
    refreshPin(marker);
 
    bindPinInteraction(marker);
 
    pins.push(marker);
    applyPinLayerFilter();
    openEditPanel(marker, { focusJapaneseInput: true });
  }
 
  map.on("click", e => {
    if (gridFillSelecting) { selectGridFillCell(e.latlng); return; }
    if (subtractDrawing) {
      const pts = subtractDrawing.points;
      if (!pts.length || e.latlng.distanceTo(pts[pts.length - 1]) > 0.2) pts.push(e.latlng);
      subtractDrawing.preview.setLatLngs(pts);
      return;
    }
    if (window.fireGridSuppressNextClick) {
      window.fireGridSuppressNextClick = false;
      return;
    }
 
    if (dragShapeState) {
      return;
    }
 
    if (measureSettings.active) {
      if (measureSettings.type === "distance") { handleDistanceClick(e.latlng); return; }
      if (measureSettings.type === "polyline") {
        if (measurePolylineClickTimer) return;
        measurePolylineClickTimer = setTimeout(() => {
          handleMeasurePolylineClick(e.latlng);
          measurePolylineClickTimer = null;
        }, 220);
        return;
      }
      return;
    }
 
    if (pasteMode && copiedShapeData) {
      pasteCopiedShape(e.latlng);
      return;
    }
 
    if (drawSettings.type === "polyline") {
      if (polylineClickTimer) return;
      polylineClickTimer = setTimeout(() => {
        handlePolylineDrawing(e.latlng);
        polylineClickTimer = null;
      }, 220);
      return;
    }
 
    if (drawSettings.type === "text") {
      const value = (textContentInput?.value || "").trim();
      if (!value) { alert("配置するテキストを入力してください。"); return; }
      addTextItem({ text:value, lat:e.latlng.lat, lng:e.latlng.lng, color:textColorInput.value, backgroundEnabled:textBackgroundEnabled.checked, backgroundColor:textBackgroundColorInput.value, backgroundOpacity:Math.max(0,Math.min(1,Number(textBackgroundOpacityInput.value||0)/100)), fontFamily:textFontFamilyInput.value, fontSize:Number(textFontSizeInput.value), bold:textBoldInput.checked, orientation:textOrientationInput.value, boxWidth:Number(textBoxWidthInput.value), boxHeight:Number(textBoxHeightInput.value) });
      return;
    }

    if (drawSettings.type === "line") return handleLineDrawing(e.latlng);
    if (drawSettings.type === "rectangle") return handleRectangleDrawing(e.latlng);
    if (drawSettings.type === "circle") return handleCircleDrawing(e.latlng);
    if (drawSettings.type === "arrow") return handleArrowDrawing(e.latlng);
    if (drawSettings.type !== "none") return;
 
    addPin(e.latlng);
  });
 

  if (removeAttachmentBtn) {
    removeAttachmentBtn.addEventListener("click", () => {
      if (!selectedPin) return;
      const hasAttachment = !!(selectedPin.data.attachmentDataUrl || pendingAttachment);
      if (!hasAttachment) return;
      if (!confirm("この添付ファイルを削除しますか？")) return;

      selectedPin.data.attachmentName = "";
      selectedPin.data.attachmentDataUrl = "";
      pendingAttachment = null;
      attachment.value = "";
      attachmentInfo.textContent = "添付なし";
      attachmentPreview.removeAttribute("src");
      attachmentPreview.style.display = "none";
      removeAttachmentBtn.style.display = "none";
      refreshPin(selectedPin);
    });
  }

  attachment.addEventListener("change", () => {
    const file = attachment.files[0];
 
    if (!file) {
      pendingAttachment = null;
      return;
    }
 
    const normalizedMimeType = String(file.type || "").toLowerCase();
    if (!ATTACHMENT_ALLOWED_MIME_TYPES.has(normalizedMimeType)) {
      alert("添付できる画像は JPEG・PNG・WebP のみです。");
      attachment.value = "";
      pendingAttachment = null;
      return;
    }
    if (!Number.isFinite(file.size) || file.size <= 0 || file.size > ATTACHMENT_MAX_BYTES) {
      alert("添付画像は1ファイル5MB以下にしてください。");
      attachment.value = "";
      pendingAttachment = null;
      return;
    }
 
    const reader = new FileReader();
 
    reader.onload = () => {
      const safeDataUrl = getSafeImageDataUrl(reader.result);
      if (!safeDataUrl) {
        alert("添付画像を安全に読み込めませんでした。JPEG・PNG・WebP（5MB以下）を選択してください。");
        attachment.value = "";
        pendingAttachment = null;
        return;
      }
      pendingAttachment = { name: file.name, dataUrl: safeDataUrl };
      attachmentInfo.textContent = "選択中：" + file.name;
      attachmentPreview.src = safeDataUrl;
      attachmentPreview.style.display = "block";
      if (removeAttachmentBtn) removeAttachmentBtn.style.display = "block";
    };
 
    reader.readAsDataURL(file);
  });
 
  savePin.addEventListener("click", () => {
    if (!selectedPin) return;
 
    selectedPin.data.type = normalizePinType(pinType.value);
    selectedPin.data.gridNo = gridNo.value;
    selectedPin.data.incidentNo = incidentNo.value;
    selectedPin.data.disasterArea = disasterArea.value;
    selectedPin.data.summary = summary.value;
    selectedPin.data.assignedVehicles = cloneAssignedVehicles(editVehicleSelection);
    selectedPin.data.freeUnits = units.value;
    selectedPin.data.units = buildUnitsText(selectedPin.data.assignedVehicles, selectedPin.data.freeUnits);
    selectedPin.data.injured = parseInt(injuredCount.value) || 0;
 
    if (pendingAttachment) {
      selectedPin.data.attachmentName = pendingAttachment.name;
      selectedPin.data.attachmentDataUrl = pendingAttachment.dataUrl;
    }
 
    updateHistoryItemFromPin(selectedPin);
    renderActivityHistory();
    renderVehicleList();
 
    refreshPin(selectedPin);
    editPanel.style.display = "none";
  });
 
  closePanel.addEventListener("click", () => {
    resetPinCoordinateEdit();
    editPanel.style.display = "none";
  });
 
 
  function latLngToPlain(latlng) {
    return { lat: latlng.lat, lng: latlng.lng };
  }
 
  function plainToLatLng(point) {
    return L.latLng(point.lat, point.lng);
  }
 

  function getTrackStyle() {
    return {
      color: (trackColor && trackColor.value) || "#facc15",
      weight: trackWeight ? Number(trackWeight.value || 5) : 5,
      opacity: 1
    };
  }

  function updateTrackStatus() {
    if (trackWeightValue && trackWeight) trackWeightValue.textContent = String(trackWeight.value || 5);
    if (trackStatusText) {
      if (!tracks.length) {
        trackStatusText.textContent = "未読込";
      } else {
        const totalPoints = tracks.reduce((sum, item) => sum + (Array.isArray(item.points) ? item.points.length : 0), 0);
        trackStatusText.textContent = `${tracks.length}件・${totalPoints}点`;
      }
    }
    renderTrackItemList();
  }

  function renderTrackItemList() {
    if (!trackItemList) return;
    trackItemList.innerHTML = "";
    if (!tracks.length) {
      trackItemList.innerHTML = '<p class="emptyTrackItem">軌跡はありません。</p>';
      return;
    }

    tracks.forEach(item => {
      const card = document.createElement("div");
      card.className = "trackItemCard";

      const name = document.createElement("div");
      name.className = "trackItemName";
      name.textContent = item.name || "GPX軌跡";
      name.title = item.name || "GPX軌跡";

      const colorInput = document.createElement("input");
      colorInput.type = "color";
      colorInput.className = "trackItemColor";
      colorInput.value = item.color || "#facc15";
      colorInput.title = "この軌跡の色を変更";
      colorInput.addEventListener("input", () => {
        item.color = colorInput.value;
        if (item.layer && typeof item.layer.setStyle === "function") item.layer.setStyle({ color: item.color });
        renderLayerTrackItemList();
      });

      const weightWrap = document.createElement("label");
      weightWrap.className = "trackItemWeightWrap";
      weightWrap.title = "この軌跡の線の太さを変更";

      const weightLabel = document.createElement("span");
      weightLabel.className = "trackItemWeightLabel";
      weightLabel.textContent = `太さ ${Number(item.weight || 5)}`;

      const weightInput = document.createElement("input");
      weightInput.type = "range";
      weightInput.min = "1";
      weightInput.max = "12";
      weightInput.step = "1";
      weightInput.value = String(Number(item.weight || 5));
      weightInput.className = "trackItemWeight";
      weightInput.addEventListener("input", () => {
        item.weight = Number(weightInput.value || 5);
        weightLabel.textContent = `太さ ${item.weight}`;
        if (item.layer && typeof item.layer.setStyle === "function") {
          item.layer.setStyle({ weight: item.weight });
        }
      });

      weightWrap.appendChild(weightLabel);
      weightWrap.appendChild(weightInput);

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "trackItemDelete";
      deleteBtn.textContent = "削除";
      deleteBtn.addEventListener("click", () => {
        if (!confirm(`「${item.name || "GPX軌跡"}」を削除しますか？`)) return;
        if (item.layer) trackLayer.removeLayer(item.layer);
        tracks = tracks.filter(track => track.id !== item.id);
        updateTrackStatus();
        applyTrackLayerFilter();
      });

      card.appendChild(name);
      card.appendChild(colorInput);
      card.appendChild(weightWrap);
      card.appendChild(deleteBtn);
      trackItemList.appendChild(card);
    });
  }

  function parseGpxText(text) {
    const source = String(text || "").trim();
    if (!source) throw new Error("GPXファイルの中身が空です。");
    const doc = new DOMParser().parseFromString(source, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("GPXファイルの形式を確認してください。");
    const segments = [];
    const trksegs = Array.from(doc.getElementsByTagName("trkseg"));
    if (trksegs.length) {
      trksegs.forEach(seg => {
        const pts = Array.from(seg.getElementsByTagName("trkpt")).map(node => ({
          lat: Number(node.getAttribute("lat")),
          lng: Number(node.getAttribute("lon"))
        })).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        if (pts.length >= 2) segments.push(pts);
      });
    }
    if (!segments.length) {
      const pts = Array.from(doc.getElementsByTagName("rtept")).map(node => ({
        lat: Number(node.getAttribute("lat")),
        lng: Number(node.getAttribute("lon"))
      })).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      if (pts.length >= 2) segments.push(pts);
    }
    if (!segments.length) throw new Error("trkpt または rtept が2点以上あるGPXファイルを選択してください。");
    return segments;
  }

  function readSelectedGpxFile() {
    return new Promise((resolve, reject) => {
      const file = gpxFileInput && gpxFileInput.files ? gpxFileInput.files[0] : null;
      if (!file) {
        reject(new Error("GPXファイルを選択してください。"));
        return;
      }
      const fileName = String(file.name || "");
      const GPX_MAX_BYTES = 10 * 1024 * 1024;
      if (!Number.isFinite(file.size) || file.size <= 0 || file.size > GPX_MAX_BYTES) {
        reject(new Error("GPXファイルは10MB以下にしてください。"));
        return;
      }
      if (fileName && !fileName.toLowerCase().endsWith(".gpx")) {
        reject(new Error(".gpx ファイルを選択してください。"));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve({ text: String(reader.result || ""), name: fileName || "GPX軌跡" });
      reader.onerror = () => reject(new Error("GPXファイルの読み込みに失敗しました。"));
      reader.readAsText(file, "UTF-8");
    });
  }

  function renderTrackItem(item) {
    if (!item || !Array.isArray(item.points) || item.points.length < 2) return null;
    const layer = L.polyline(item.points.map(p => [p.lat, p.lng]), {
      color: item.color || "#facc15",
      weight: Number(item.weight || 5),
      opacity: Number(item.opacity ?? 1),
      interactive: true
    }).addTo(trackLayer);
    layer.bindTooltip(item.name || "GPX軌跡");
    item.layer = layer;
    return layer;
  }

  async function applyGpxTrack() {
    try {
      const fileData = await readSelectedGpxFile();
      const segments = parseGpxText(fileData.text);
      const style = getTrackStyle();
      const created = [];
      const baseName = String(fileData.name || "GPX軌跡").replace(/\.gpx$/i, "");
      segments.forEach((points, index) => {
        const item = {
          id: `track_${Date.now()}_${trackSerial++}`,
          name: segments.length > 1 ? `${baseName}_${index + 1}` : baseName,
          color: style.color,
          weight: style.weight,
          opacity: style.opacity,
          visible: true,
          points
        };
        tracks.push(item);
        renderTrackItem(item);
        created.push(item);
      });
      updateTrackStatus();
      applyTrackLayerFilter();
      const bounds = L.latLngBounds(created.flatMap(item => item.points.map(p => [p.lat, p.lng])));
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30] });
    } catch (error) {
      alert(error.message || "GPX軌跡の読み込みに失敗しました。");
    }
  }

  function clearGpxTracks() {
    trackLayer.clearLayers();
    tracks = [];
    updateTrackStatus();
    applyTrackLayerFilter();
  }

  function serializeTracks() {
    return tracks.map(item => ({
      id: item.id,
      name: item.name || "GPX軌跡",
      color: item.color || "#facc15",
      weight: Number(item.weight || 5),
      opacity: Number(item.opacity ?? 1),
      visible: item.visible !== false,
      points: (item.points || []).map(latLngToPlain)
    })).filter(item => item.points.length >= 2);
  }

  function restoreTracks(list) {
    trackLayer.clearLayers();
    tracks = [];
    (Array.isArray(list) ? list : []).forEach(item => {
      const points = (item.points || []).map(p => ({ lat: Number(p.lat), lng: Number(p.lng) })).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      if (points.length < 2) return;
      const restored = {
        id: item.id || `track_${Date.now()}_${trackSerial++}`,
        name: item.name || "GPX軌跡",
        color: item.color || "#facc15",
        weight: Number(item.weight || 5),
        opacity: Number(item.opacity ?? 1),
        visible: item.visible !== false,
        points
      };
      tracks.push(restored);
      try {
        renderTrackItem(restored);
      } catch (error) {
        console.warn("GPX軌跡の地図復元に失敗しました。", error);
      }
    });
    updateTrackStatus();
    applyTrackLayerFilter();
  }

  function serializeMeasurements() {
    return measurements.map(item => ({
      id: item.id,
      number: item.number,
      name: item.name || "名称未設定",
      type: item.type,
      style: item.style,
      points: (item.points || []).map(latLngToPlain),
      subtractRings: (item.subtractRings || []).map(ring => ring.map(latLngToPlain)),
      areaM2: item.areaM2 || 0,
      areaHa: item.areaHa || 0,
      gridRange: item.gridRange || null,
      visible: item.visible !== false
    }));
  }
 
  function serializeDrawings() {
    return drawings.map(item => getShapeData(item.layer)).filter(Boolean);
  }
 
  function serializePins() {
    return pins.map(marker => ({ ...marker.data }));
  }
 

  function countLayerGroupItems(layerGroup) {
    try {
      if (!layerGroup || typeof layerGroup.eachLayer !== "function") return null;
      let count = 0;
      layerGroup.eachLayer(() => { count += 1; });
      return count;
    } catch (error) {
      return "ERR:" + (error?.message || error);
    }
  }

  function getGlinkObjectDiagnosis() {
    const serializedPins = (() => { try { return serializePins(); } catch (e) { return { error: e?.message || String(e) }; } })();
    const serializedDrawings = (() => { try { return serializeDrawings(); } catch (e) { return { error: e?.message || String(e) }; } })();
    const serializedMeasurements = (() => { try { return serializeMeasurements(); } catch (e) { return { error: e?.message || String(e) }; } })();
    const serializedTracks = (() => { try { return serializeTracks(); } catch (e) { return { error: e?.message || String(e) }; } })();

    return {
      purpose: "どの配列・レイヤーにピン／図形／計測／GPXが保持されているかを確認する診断です。",
      arrays: {
        pins: Array.isArray(pins) ? pins.length : "not-array",
        drawings: Array.isArray(drawings) ? drawings.length : "not-array",
        measurements: Array.isArray(measurements) ? measurements.length : "not-array",
        tracks: Array.isArray(tracks) ? tracks.length : "not-array",
        activityHistory: Array.isArray(activityHistory) ? activityHistory.length : "not-array"
      },
      layers: {
        pinLayer: countLayerGroupItems(pinLayer),
        drawingLayer: countLayerGroupItems(drawingLayer),
        measureLayer: countLayerGroupItems(measureLayer),
        trackLayer: countLayerGroupItems(trackLayer)
      },
      serialized: {
        pins: Array.isArray(serializedPins) ? serializedPins.length : serializedPins,
        drawings: Array.isArray(serializedDrawings) ? serializedDrawings.length : serializedDrawings,
        measurements: Array.isArray(serializedMeasurements) ? serializedMeasurements.length : serializedMeasurements,
        tracks: Array.isArray(serializedTracks) ? serializedTracks.length : serializedTracks
      },
      sample: {
        pin: Array.isArray(serializedPins) ? (serializedPins[0] || null) : null,
        drawing: Array.isArray(serializedDrawings) ? (serializedDrawings[0] || null) : null,
        measurement: Array.isArray(serializedMeasurements) ? (serializedMeasurements[0] || null) : null,
        track: Array.isArray(serializedTracks) ? (serializedTracks[0] || null) : null
      }
    };
  }

  function showGlinkObjectDiagnosisPanel() {
    // Build026.1: 開発用診断パネルは完成版UIでは表示しない。
    // 診断データ取得関数は保守用に残す。
    const diagnosis = getGlinkObjectDiagnosis();
    glinkDiagLog("fixed object diagnosis manual hidden", diagnosis);
    return diagnosis;
  }

  window.gLinkShowObjectDiagnosis = showGlinkObjectDiagnosisPanel;
  window.gLinkGetObjectDiagnosis = getGlinkObjectDiagnosis;
 
  function plainBoundsFromAnyBounds(boundsLike) {
    if (!boundsLike) return null;
 
    if (typeof boundsLike.getSouthWest === "function" && typeof boundsLike.getNorthEast === "function") {
      return {
        southWest: latLngToPlain(boundsLike.getSouthWest()),
        northEast: latLngToPlain(boundsLike.getNorthEast())
      };
    }
 
    if (boundsLike._southWest && boundsLike._northEast) {
      return {
        southWest: { lat: Number(boundsLike._southWest.lat), lng: Number(boundsLike._southWest.lng) },
        northEast: { lat: Number(boundsLike._northEast.lat), lng: Number(boundsLike._northEast.lng) }
      };
    }
 
    if (boundsLike.southWest && boundsLike.northEast) {
      return {
        southWest: { lat: Number(boundsLike.southWest.lat), lng: Number(boundsLike.southWest.lng) },
        northEast: { lat: Number(boundsLike.northEast.lat), lng: Number(boundsLike.northEast.lng) }
      };
    }
 
    return null;
  }
 
  function plainCenterFromAnyCenter(centerLike) {
    if (!centerLike) return null;
    if (typeof centerLike.lat === "number" && typeof centerLike.lng === "number") {
      return { lat: centerLike.lat, lng: centerLike.lng };
    }
    return null;
  }
 
  const AREA_TRANSFER_DB_NAME = "gLinkAreaTransferDb";
  const AREA_TRANSFER_STORE_NAME = "transfers";

  function openAreaTransferDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("このブラウザは一時引継ぎ保存に対応していません。"));
        return;
      }
      const request = indexedDB.open(AREA_TRANSFER_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(AREA_TRANSFER_STORE_NAME)) {
          db.createObjectStore(AREA_TRANSFER_STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("一時引継ぎ保存を開けませんでした。"));
    });
  }

  async function saveAreaTransferData(id, data) {
    const db = await openAreaTransferDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(AREA_TRANSFER_STORE_NAME, "readwrite");
        tx.objectStore(AREA_TRANSFER_STORE_NAME).put({ id, data, createdAt: Date.now() });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("編集内容を一時保存できませんでした。"));
        tx.onabort = () => reject(tx.error || new Error("編集内容の一時保存が中断されました。"));
      });
    } finally {
      db.close();
    }
  }

  function makeAreaTransferId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return `area-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  async function startDisasterAreaReconfiguration() {
    const confirmed = confirm(
      "現在の編集内容を保持したまま、新しいタブで災害エリアを再設定します。\n\n" +
      "・現在のタブは確認用として残ります\n" +
      "・新しいタブへ全データを複製します\n" +
      "・新しい範囲に合わせてグリッド番号を再計算します\n" +
      "・現在のタブのライブ自動送信は停止します"
    );
    if (!confirmed) return;

    const areaWindow = window.open("about:blank", "_blank");
    if (!areaWindow) {
      alert("新しいタブを開けませんでした。ブラウザのポップアップ許可を確認してください。");
      return;
    }

    try {
      const transferId = makeAreaTransferId();
      const transferData = buildGlinkData();
      transferData.areaReconfiguration = {
        sourceCreatedAt: new Date().toISOString(),
        sourceBounds: transferData.session?.bounds || transferData.bounds || null
      };
      await saveAreaTransferData(transferId, transferData);

      if (liveAutoSendCheckbox) {
        liveAutoSendCheckbox.checked = false;
        approvedLiveAutoSendSeconds = 0;
        if (liveAutoSendInterval) { liveAutoSendInterval.value = ""; liveAutoSendInterval.disabled = true; }
        if (liveAutoSendSettings) liveAutoSendSettings.hidden = true;
        clearLiveAutoSendTimer();
      }

      areaWindow.location.replace(`area.html?reconfigure=${encodeURIComponent(transferId)}`);
    } catch (error) {
      try { areaWindow.close(); } catch (closeError) {}
      console.error("災害エリア再設定の準備に失敗しました。", error);
      alert(`災害エリア再設定の準備に失敗しました。\n${error?.message || error}`);
    }
  }

  function buildGlinkData() {
    glinkDiagLog("fixed buildGlinkData start", { session, mapCenter: (map && map.getCenter) ? map.getCenter() : null, mapZoom: (map && map.getZoom) ? map.getZoom() : null, fixedMapType: fixedMapType ? fixedMapType.value : null });
    glinkDiagLog("fixed object diagnosis before buildGlinkData", getGlinkObjectDiagnosis());
    const savedBounds = plainBoundsFromAnyBounds(fixedBounds) || plainBoundsFromAnyBounds(session.bounds);
    const currentMapType = fixedMapType ? fixedMapType.value : (session.mapType || "pale");
    const currentGridSize = Number(session.gridSize || 0);
    const mapReady = !!(map && map._loaded);
    const currentCenter = mapReady ? map.getCenter() : session.center;
    const currentZoom = mapReady ? map.getZoom() : session.zoom;
    const savedCenter = plainCenterFromAnyCenter(currentCenter) || plainCenterFromAnyCenter(session.center);
    return {
      appName: "G-Link〈災害情報共有システム〉",
      format: "glink",
      version: "1.6",
      build: "Build026.0-RESTORE-COMPLETE",
      savedAt: new Date().toISOString(),
      coordinateType,
      header: saveSharedHeader(getCurrentHeaderFromScreen()),
      session: {
        ...session,
        bounds: savedBounds,
        center: savedCenter,
        zoom: currentZoom,
        mapType: currentMapType,
        gridSize: currentGridSize,
        coordinateType,
        layerVisibility: { ...layerVisibility }
      },
      mapType: currentMapType,
      gridSize: currentGridSize,
      bounds: savedBounds,
      gridLineSettings: { ...gridLineSettings },
      layerVisibility: { ...layerVisibility },
      hazardSettings: typeof getHazardSettings === "function" ? getHazardSettings() : null,
      pinLegend: [
        ...Object.keys(pinLabels).map(key => ({
          type: key,
          label: pinLabels[key],
          color: pinColors[key] || pinColors.fire
        })),
        { type: "completed", label: "活動完了", color: pinColors.completed }
      ],
      activityHistoryFields: [
        "№",
        "種別",
        "グリッド番号",
        "座標",
        "覚知日時",
        "完了日時",
        "災害番号",
        "災害地区",
        "概要",
        "出動部隊",
        "傷病者人数"
      ],
      pins: serializePins(),
      drawings: serializeDrawings(),
      texts: serializeTexts(),
      tracks: serializeTracks(),
      measurements: serializeMeasurements(),
      activityHistory: activityHistory.map(item => ({ ...item })),
      water: typeof window.glinkGetViewerWater === "function" ? window.glinkGetViewerWater() : []
    };
  }
 
  function safeFileName(name) {
    return String(name || "G-Link保存データ")
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 80) || "G-Link保存データ";
  }
 
  function downloadBlob(filename, mimeType, text) {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
 
  function makeProjectTimestamp() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}`;
  }

  function saveGlinkFile() {
    // Build026.0: .glink保存は保存センター・Storageを経由せず、
    // 指揮本部モード上の現在データ（pins / drawings / measurements / tracks）から直接生成する。
    // これにより QuotaExceededError や古いgLink_saveCenterDataに左右されない。
    try {
      const data = buildGlinkData();
      const summary = glinkDiagSummarizeData(data);
      glinkDiagLog("fixed direct saveGlinkFile payload", { summary, objectDiagnosis: getGlinkObjectDiagnosis() });
      const fallback = "G-Link〈災害情報共有システム〉（固定表示モード）";
      const baseName = safeFileName(data.header?.disasterName || fallback);
      downloadBlob(`${baseName}_${makeProjectTimestamp()}.glink`, "application/json;charset=utf-8", JSON.stringify(data, null, 2));
      window.setTimeout(() => {
        try {
          alert(`G-Linkプロジェクトを保存しました。\nピン：${summary.pins}件 / 図形：${summary.drawings}件 / 計測：${summary.measurements}件 / GPX：${summary.tracks}件`);
        } catch (error) {}
      }, 50);
    } catch (error) {
      console.error("G-Linkプロジェクト保存に失敗しました。", error);
      glinkDiagLog("fixed direct saveGlinkFile failed", { message: error?.message || String(error), objectDiagnosis: getGlinkObjectDiagnosis() });
      alert("G-Linkプロジェクト保存に失敗しました。");
    }
  }

  // コンソールからも直接実行できる保険。通常は画面上の「プロジェクト保存」ボタンを使う。
  window.gLinkSaveProjectNow = saveGlinkFile;
 
  function createPinFromData(data) {
    if (!data || typeof data.lat !== "number" || typeof data.lng !== "number") return null;
    const marker = L.marker([data.lat, data.lng], { icon: createIcon(data.type, data.completed, pins.length + 1, data.units), draggable: true, keyboard: false }).addTo(pinLayer);
    marker.data = { ...data };
    refreshPin(marker);
    bindPinInteraction(marker);
    pins.push(marker);
    applyPinLayerFilter();
    return marker;
  }
 
  function restoreMeasurements(savedMeasurements) {
    measureLayer.clearLayers();
    measurements = [];
    (savedMeasurements || []).forEach(saved => {
      const points = (saved.points || []).map(plainToLatLng);
      if (points.length < 3) return;
      const style = saved.style || getMeasureStyleSnapshot();
      const number = measurements.length + 1;
      const id = saved.id || (Date.now() + "_" + Math.random().toString(16).slice(2));
      const layer = L.polygon(points, getMeasureStyleOptions(style)).addTo(measureLayer);
      const labelMarker = createMeasureNumberMarker(number, getPolygonCenter(points)).addTo(measureLayer);
      const measurement = {
        id,
        number,
        name: saved.name || "名称未設定",
        type: saved.type || "polygon",
        style,
        layer,
        labelMarker,
        points,
        subtractRings: (saved.subtractRings || []).map(ring => ring.map(plainToLatLng)),
        areaM2: 0,
        areaHa: 0,
        gridRange: { cells: [], gridCount: 0, areaM2: 0, areaHa: 0, colSpan: 0, rowSpan: 0 },
        visible: saved.visible !== false
      };
      layer._fireGridMeasurementId = id;
      attachMeasurementEvents(measurement);
      measurements.push(measurement);
      refreshMeasurementStats(measurement);
    });
    renumberMeasurements();
    applyMeasurementLayerFilter();
  }
 

  function applyGlinkProjectView(data) {
    const viewCenter = data?.session?.center || data?.center;
    const viewZoom = Number(data?.session?.zoom ?? data?.zoom);
    const hasCenter = viewCenter && Number.isFinite(Number(viewCenter.lat)) && Number.isFinite(Number(viewCenter.lng));
    window.setTimeout(() => {
      try {
        map.invalidateSize();
        if (hasCenter && Number.isFinite(viewZoom)) {
          map.setView([Number(viewCenter.lat), Number(viewCenter.lng)], viewZoom, { animate: false });
        } else if (fixedBounds) {
          map.fitBounds(fixedBounds, { padding: [0, 0], animate: false });
        }
        drawGridLines();
        drawGridOverlay();
        refreshCoordinateDisplays();
      } catch (error) {
        console.warn(".glink保存時の表示位置を復元できませんでした。", error);
      }
    }, 180);
  }

  function loadGlinkData(data, options = {}) {
    glinkDiagLog("fixed loadGlinkData called", { summary: glinkDiagSummarizeData(data), options });
    if (!data || data.format !== "glink") {
      alert("G-Link保存ファイル（.glink）として認識できませんでした。");
      return;
    }

    const sectionErrors = [];
    const runSection = (name, fn) => {
      try {
        fn();
        glinkDiagLog(`fixed restore section ok: ${name}`, { counts: getCurrentRestoredCountSummary() });
      } catch (error) {
        const message = error?.message || String(error);
        sectionErrors.push({ section: name, message });
        console.warn(`.glink復元 ${name} で失敗しました。`, error);
        glinkDiagLog(`fixed restore section failed: ${name}`, { message, stack: error?.stack || "" });
      }
    };

    runSection("header", () => {
      if (!data.header) return;
      if (headerDateTime) headerDateTime.value = data.header.dateTime || headerDateTime.value;
      const disasterNameInput = document.getElementById("disasterName");
      const createdUnitInput = document.getElementById("createdUnit");
      if (disasterNameInput) disasterNameInput.value = data.header.disasterName || "";
      if (createdUnitInput) createdUnitInput.value = data.header.createdUnit || "";
      adjustHeaderFieldsNoWrap();
      saveSharedHeader(getCurrentHeaderFromScreen());
    });

    runSection("session/map", () => {
      if (!data.session) return;
      glinkDiagLog("fixed loadGlinkData applying session", { beforeSession: session, incomingSession: data.session });
      Object.assign(session, data.session);
      if(!Array.isArray(data.session.gridFillSources))delete session.gridFillSources;
      const normalizedDataBounds = normalizePlainBoundsForStartup(data.session.bounds || data.bounds);
      if (normalizedDataBounds) {
        const restoredBounds = L.latLngBounds(
          plainToLatLng(normalizedDataBounds.southWest),
          plainToLatLng(normalizedDataBounds.northEast)
        );
        session.bounds = {
          _southWest: { ...normalizedDataBounds.southWest },
          _northEast: { ...normalizedDataBounds.northEast },
          southWest: { ...normalizedDataBounds.southWest },
          northEast: { ...normalizedDataBounds.northEast }
        };
        fixedBounds = restoredBounds;
        displayBounds = restoredBounds;
        map.fitBounds(restoredBounds, { padding: [0, 0], animate: false });
      }
      if (data.session.center) session.center = plainToLatLng(data.session.center);
      if (Number.isFinite(Number(data.session.zoom))) session.zoom = Number(data.session.zoom);
      const restoredMapType = data.session.mapType || data.mapType;
      if (restoredMapType && mapLayers[restoredMapType]) changeBaseMap(restoredMapType);
    });

    runSection("coordinate", () => {
      if (!(data.coordinateType || data.session?.coordinateType)) return;
      coordinateType = (data.coordinateType || data.session.coordinateType) === "decimal" ? "decimal" : "dms";
      refreshCoordinateDisplays();
    });

    runSection("grid", () => {
      if (data.gridLineSettings) {
        gridLineSettings = { ...gridLineSettings, ...data.gridLineSettings };
        applyGridLineSettingsToControls();
      }
      drawGridLines();
      drawGridOverlay();
      layerVisibility = normalizeLayerVisibility(data.layerVisibility || data.session?.layerVisibility || defaultLayerVisibility);
      applyLayerVisibility({ skipSessionSave: true });
    });

    runSection("pins", () => {
      pinLayer.clearLayers();
      pins = [];
      (Array.isArray(data.pins) ? data.pins : []).forEach(pinData => {
        if (pinData && typeof pinData === "object" && pinData.attachmentDataUrl) {
          const safeAttachment = getSafeImageDataUrl(pinData.attachmentDataUrl);
          pinData = { ...pinData, attachmentDataUrl: safeAttachment };
          if (!safeAttachment) pinData.attachmentName = "";
        }
        createPinFromData(pinData);
      });
    });

    runSection("drawings", () => {
      drawingLayer.clearLayers();
      drawings = [];
      (Array.isArray(data.drawings) ? data.drawings : []).forEach(item => createShapeFromData(item));
    });

    runSection("texts", () => { restoreTexts(Array.isArray(data.texts) ? data.texts : []); });

    runSection("tracks", () => {
      restoreTracks(Array.isArray(data.tracks) ? data.tracks : []);
    });

    runSection("measurements", () => {
      restoreMeasurements(Array.isArray(data.measurements) ? data.measurements : []);
    });

    runSection("activityHistory", () => {
      activityHistory = Array.isArray(data.activityHistory) ? data.activityHistory.map(item => ({ ...item })) : [];
      renderActivityHistory();
    });

    runSection("hazard", () => {
      if (data.hazardSettings && typeof applyHazardSettings === "function") applyHazardSettings(data.hazardSettings);
    });

    runSection("ui/final-view", () => {
      updateMeasureSummaryBanner();
      renderMeasureList();
      applyGlinkProjectView(data);
      applyLayerVisibility({ skipSessionSave: true });
      refreshCoordinateDisplays();
      if (data.areaReconfiguration) refreshGridDependentData();
    });

    const restoredCounts = getCurrentRestoredCountSummary();
    glinkDiagLog("fixed loadGlinkData completed", {
      afterSession: session,
      mapCenter: (map && map.getCenter) ? map.getCenter() : null,
      mapZoom: (map && map.getZoom) ? map.getZoom() : null,
      savedCounts: getGlinkProjectCountSummary(data),
      restoredCounts,
      sectionErrors
    });

    if (sectionErrors.length) {
      const msg = sectionErrors.map(e => `${e.section}: ${e.message}`).join(" / ");
      glinkDiagLog("fixed loadGlinkData completed with section errors", { msg });
      if (!options.silent) alert("一部の復元に失敗しました。\n" + msg);
    } else if (!options.silent) {
      alert("G-Link保存ファイルを読み込みました。");
    }
  }

 
  function getGlinkProjectCountSummary(data) {
    return {
      pins: Array.isArray(data?.pins) ? data.pins.length : 0,
      drawings: Array.isArray(data?.drawings) ? data.drawings.length : 0,
      texts: Array.isArray(data?.texts) ? data.texts.length : 0,
      measurements: Array.isArray(data?.measurements) ? data.measurements.length : 0,
      tracks: Array.isArray(data?.tracks) ? data.tracks.length : 0,
      activityHistory: Array.isArray(data?.activityHistory) ? data.activityHistory.length : 0
    };
  }

  function getCurrentRestoredCountSummary() {
    return {
      pins: Array.isArray(pins) ? pins.length : 0,
      drawings: Array.isArray(drawings) ? drawings.length : 0,
      texts: Array.isArray(texts) ? texts.length : 0,
      measurements: Array.isArray(measurements) ? measurements.length : 0,
      tracks: Array.isArray(tracks) ? tracks.length : 0,
      activityHistory: Array.isArray(activityHistory) ? activityHistory.length : 0
    };
  }

  function showGlinkRestoreVerificationPanel(saved, restored, reason) {
    // Build026.1: 復元確認パネルは完成版UIでは表示しない。
    // 復元件数は診断ログにのみ保持し、復元エンジン本体は変更しない。
    const ok = ["pins", "drawings", "measurements", "tracks", "activityHistory"].every(key => Number(saved?.[key] || 0) === Number(restored?.[key] || 0));
    glinkDiagLog("fixed restore verification hidden", { saved, restored, reason, ok });
  }

  let glinkStartupRestoreCompleteApplied = false;
  function readGlinkRestoreDataForComplete() {
    if (startupGlinkRestoreData && startupGlinkRestoreData.format === "glink") return startupGlinkRestoreData;
    try {
      const raw = sessionStorage.getItem("gLink_pendingRestoreData") || localStorage.getItem("gLink_pendingRestoreData");
      if (!raw) return null;
      const data = JSON.parse(raw);
      return data && data.format === "glink" ? data : null;
    } catch (error) {
      glinkDiagLog("fixed complete restore read failed", { message: error?.message || String(error) });
      return null;
    }
  }

  function applyGlinkStartupRestoreComplete(reason = "manual") {
    if (glinkStartupRestoreCompleteApplied) return false;
    const data = readGlinkRestoreDataForComplete();
    if (!data) {
      glinkDiagLog("fixed complete restore skipped - no data", { reason, storage: glinkDiagStorageSnapshot() });
      return false;
    }
    glinkStartupRestoreCompleteApplied = true;
    const savedCounts = getGlinkProjectCountSummary(data);
    glinkDiagLog("fixed complete restore start", { reason, savedCounts, summary: glinkDiagSummarizeData(data) });
    try {
      loadGlinkData(data, { silent: true, completeRestore: true, reason });
      const restoredCounts = getCurrentRestoredCountSummary();
      glinkDiagLog("fixed complete restore finished", { reason, savedCounts, restoredCounts, storage: glinkDiagStorageSnapshot() });
      showGlinkRestoreVerificationPanel(savedCounts, restoredCounts, reason);
      try {
        const restoredJson = JSON.stringify(data);
        sessionStorage.setItem("gLink_workingData", restoredJson);
        localStorage.setItem("gLink_workingData", restoredJson);
        sessionStorage.removeItem("gLink_pendingRestoreData");
        localStorage.removeItem("gLink_pendingRestoreData");
        sessionStorage.removeItem("gLink_saveCenterData");
        localStorage.removeItem("gLink_saveCenterData");
        sessionStorage.removeItem("gLink_returnBackupData");
        localStorage.removeItem("gLink_returnBackupData");
        sessionStorage.removeItem("gLink_returnFromSaveCenter");
        localStorage.removeItem("gLink_returnFromSaveCenter");
      } catch (storageError) {
        glinkDiagLog("fixed complete restore storage cleanup warning", { message: storageError?.message || String(storageError) });
      }
      return true;
    } catch (error) {
      glinkStartupRestoreCompleteApplied = false;
      console.error(".glink完全復元に失敗しました。", error);
      glinkDiagLog("fixed complete restore failed", { reason, message: error?.message || String(error), savedCounts });
      alert(".glinkの完全復元に失敗しました。");
      return false;
    }
  }

  function openGlinkFile(file) {
    if (!file) return;
    const GLINK_MAX_BYTES = 50 * 1024 * 1024;
    if (!Number.isFinite(file.size) || file.size <= 0 || file.size > GLINK_MAX_BYTES) {
      alert(".glinkファイルは50MB以下にしてください。");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        loadGlinkData(JSON.parse(reader.result));
      } catch (error) {
        console.error(error);
        alert("ファイルの読み込みに失敗しました。");
      }
    };
    reader.readAsText(file, "utf-8");
  }
 
  function csvEscape(value) {
    const text = String(value ?? "");
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }
 
  function downloadCsv(filename, rows) {
    const csv = rows.map(row => row.map(csvEscape).join(",")).join("\r\n");
    downloadBlob(filename, "text/csv;charset=utf-8", "\ufeff" + csv);
  }
 
  function exportActivityHistoryCsv() {
    const rows = [["No", "№", "活動状態", "種別", "覚知日時", "完了日時", "グリッド", "座標", "災害番号", "災害地区", "概要", "出動部隊", "傷病者人数"]];
    pins.map(makeHistoryItemFromPin).sort((a,b) => Number(a.pinNo||0)-Number(b.pinNo||0)).forEach((item, index) => {
      const coordinateText = (typeof item.lat === "number" && typeof item.lng === "number") ? formatLatLngPair(item.lat, item.lng) : "";
      rows.push([
        index + 1,
        getHistoryPinNo(item),
        item.statusLabel || "未対応",
        typeLabel(normalizePinType(item.type)),
        item.awarenessLabel || "",
        item.completedLabel || "",
        item.gridNo || "",
        coordinateText,
        item.incidentNo || "",
        item.disasterArea || "",
        item.summary || "",
        item.units || "",
        item.injured ?? 0
      ]);
    });
    downloadCsv("G-Link_活動一覧.csv", rows);
  }
 
  function exportMeasurementCsv() {
    const rows = [["No", "名称", "面積㎡", "面積ha", "範囲グリッド数", "範囲㎡", "範囲ha", "線色", "塗りつぶし色", "透明度", "線幅"]];
    measurements.forEach(item => {
      rows.push([
        item.number,
        getMeasurementDisplayName(item),
        Math.round(item.areaM2 || 0),
        (item.areaHa || 0).toFixed(3),
        item.gridRange?.gridCount || 0,
        Math.round(item.gridRange?.areaM2 || 0),
        (item.gridRange?.areaHa || 0).toFixed(3),
        item.style?.lineColor || "",
        item.style?.fillColor || "",
        Math.round((item.style?.opacity ?? 0) * 100) + "%",
        item.style?.weight || ""
      ]);
    });
    downloadCsv("G-Link_計測図形.csv", rows);
  }
 
 
  function restoreWorkingDataAfterSaveCenter() {
    const shouldRestore = isGlinkRestoreMode || sessionStorage.getItem("gLink_returnFromSaveCenter") === "1" || localStorage.getItem("gLink_returnFromSaveCenter") === "1";
    if (!shouldRestore) return false;
    sessionStorage.removeItem("gLink_returnFromSaveCenter");
    localStorage.removeItem("gLink_returnFromSaveCenter");
    try {
      const raw = isGlinkRestoreMode
        ? (sessionStorage.getItem("gLink_pendingRestoreData") || localStorage.getItem("gLink_pendingRestoreData"))
        : (sessionStorage.getItem("gLink_workingData")
          || sessionStorage.getItem("gLink_returnBackupData")
          || sessionStorage.getItem("gLink_saveCenterData")
          || localStorage.getItem("gLink_workingData")
          || localStorage.getItem("gLink_returnBackupData")
          || localStorage.getItem("gLink_saveCenterData"));
      if (!raw) return false;
      const data = JSON.parse(raw);
      glinkDiagLog("fixed restoreWorkingData parsed", { summary: glinkDiagSummarizeData(data), shouldRestore, storage: glinkDiagStorageSnapshot() });
      if (!data || data.format !== "glink") return false;
      loadGlinkData(data, { silent: true });
      if (data.session) {
        const sessionForReturn = { ...data.session };
        const normalizedBounds = normalizePlainBoundsForStartup(data.session.bounds || data.bounds);
        if (normalizedBounds) {
          sessionForReturn.bounds = {
            _southWest: { ...normalizedBounds.southWest },
            _northEast: { ...normalizedBounds.northEast },
            southWest: { ...normalizedBounds.southWest },
            northEast: { ...normalizedBounds.northEast }
          };
        }
        sessionStorage.setItem("disasterSession", JSON.stringify(sessionForReturn));
      }
      applyGlinkProjectView(data);
    glinkDiagLog("fixed loadGlinkData completed", { afterSession: session, mapCenter: (map && map.getCenter) ? map.getCenter() : null, mapZoom: (map && map.getZoom) ? map.getZoom() : null, counts: glinkDiagSummarizeData(data) });
      sessionStorage.removeItem("gLink_pendingRestoreData");
      localStorage.removeItem("gLink_pendingRestoreData");
      if (isGlinkRestoreMode) {
        // .glink復元完了後も古いlocalStorageが次回起動で優先されないよう、
        // 復元済みの同一データだけをworkingDataとして残し、saveCenterData等は消す。
        const restoredJson = JSON.stringify(data);
        sessionStorage.setItem("gLink_workingData", restoredJson);
        localStorage.setItem("gLink_workingData", restoredJson);
        sessionStorage.removeItem("gLink_saveCenterData");
        localStorage.removeItem("gLink_saveCenterData");
        sessionStorage.removeItem("gLink_returnBackupData");
        localStorage.removeItem("gLink_returnBackupData");
      }
      glinkDiagLog("fixed restore completed", { restoreMode: isGlinkRestoreMode, storage: glinkDiagStorageSnapshot() });
      return true;
    } catch (error) {
      console.warn("保存センターから戻った作業状態を復元できませんでした。", error);
      return false;
    }
  }

  glinkDiagLog("fixed before restoreWorkingDataAfterSaveCenter", { storage: glinkDiagStorageSnapshot() });
  if (isGlinkRestoreMode) {
    // Build026.0: .glink起動時は保存センター復帰処理ではなく、
    // 専用の完全復元処理を地図初期化後に必ず実行する。
    renderActivityHistory();
    window.setTimeout(() => applyGlinkStartupRestoreComplete("post-init-250ms"), 250);
    window.setTimeout(() => applyGlinkStartupRestoreComplete("post-init-800ms"), 800);
    try { map.whenReady(() => window.setTimeout(() => applyGlinkStartupRestoreComplete("map-ready"), 120)); } catch (error) {}
  } else if (!restoreWorkingDataAfterSaveCenter()) {
    glinkDiagLog("fixed restoreWorkingDataAfterSaveCenter returned false - normal startup continues", { storage: glinkDiagStorageSnapshot(), session });
    renderActivityHistory();
  }
 


  /* Build023.1: 指揮本部ヘッダー自動折返し判定修正・白枠幅最適化 */
  function calculateHeaderInputCh(value, minCh, maxCh) {
    const text = String(value || "").trim();
    const count = Array.from(text).length;
    return Math.max(minCh, Math.min(maxCh, Math.ceil(count * 1.05 + 3)));
  }

  function setHeaderAdaptiveInputWidths() {
    const disasterNameInput = document.getElementById("disasterName");
    const createdUnitInput = document.getElementById("createdUnit");
    const root = document.documentElement;

    const disasterCh = calculateHeaderInputCh(disasterNameInput ? disasterNameInput.value : "", 8, 28);
    const unitCh = calculateHeaderInputCh(createdUnitInput ? createdUnitInput.value : "", 9, 30);

    root.style.setProperty("--header-disaster-input-w-0231", `${disasterCh}em`);
    root.style.setProperty("--header-unit-input-w-0231", `${unitCh}em`);
  }

  function applyHeaderWrapMode0231() {
    const titleBar = document.getElementById("titleBar");
    const headerFields = document.querySelector(".headerFields");
    if (!titleBar || !headerFields) return;

    titleBar.classList.remove("headerCompact0231");
    // レイアウト反映後に実際の横幅を確認し、収まらない場合だけ折返しを許可する。
    const overflow = headerFields.scrollWidth > headerFields.clientWidth + 2;
    if (overflow || window.innerWidth <= 760) {
      titleBar.classList.add("headerCompact0231");
    }
  }

  function updateTitleBarHeightForHeader() {
    const titleBar = document.getElementById("titleBar");
    if (!titleBar) return;
    const height = Math.ceil(titleBar.getBoundingClientRect().height || 74);
    document.documentElement.style.setProperty("--fixed-titlebar-height", `${height}px`);
    if (typeof map !== "undefined" && map && typeof map.invalidateSize === "function") {
      window.setTimeout(() => map.invalidateSize(), 0);
    }
  }

  function updateFixedHeaderDiagnostic() {
    const body = document.getElementById("fixedHeaderDiagnosticBody");
    if (!body) return;
    const titleBar = document.getElementById("titleBar");
    const titleMain = document.querySelector(".titleMain");
    const headerFields = document.querySelector(".headerFields");
    const disasterNameInput = document.getElementById("disasterName");
    const createdUnitInput = document.getElementById("createdUnit");
    const currentInfoPanel = document.getElementById("currentInfoPanel");
    const fields = [headerDateTime, disasterNameInput, createdUnitInput].filter(Boolean);
    const line = (name, el) => {
      if (!el) return `${name}：取得不可`;
      return `${name}：表示幅 ${Math.round(el.getBoundingClientRect().width)}px / 内容幅 ${Math.round(el.scrollWidth)}px / 文字数 ${(el.value || el.textContent || "").length}`;
    };
    const titleRect = titleBar ? titleBar.getBoundingClientRect() : null;
    const fieldsStyle = headerFields ? getComputedStyle(headerFields) : null;
    const overflow = headerFields ? headerFields.scrollWidth > headerFields.clientWidth + 2 : false;
    const diagnosticLines = [
      `Build：023.1 指揮本部ヘッダー自動折返し判定・白枠幅最適化`,
      `画面幅：${window.innerWidth}px`,
      `タイトルバー高さ：${titleRect ? Math.round(titleRect.height) : "取得不可"}px`,
      `ヘッダー表示幅：${headerFields ? Math.round(headerFields.clientWidth) : "取得不可"}px`,
      `ヘッダー内容幅：${headerFields ? Math.round(headerFields.scrollWidth) : "取得不可"}px`,
      `折返し判定：${titleBar && titleBar.classList.contains("headerCompact0231") ? "2段許可" : "1段優先"}`,
      `実測オーバー：${overflow ? "あり" : "なし"}`,
      `項目間隔：${fieldsStyle ? fieldsStyle.columnGap : "取得不可"}`,
      `グリッド線色：${gridLineSettings.color}`,
      `座標形式：${coordinateType === "dms" ? "60進法" : "10進法"}`,
      line("タイトル", titleMain),
      line("年月日", headerDateTime),
      line("災害名", disasterNameInput),
      line("作成部隊", createdUnitInput),
      line("座標・グリッド", currentInfoPanel),
      `切れ判定：${fields.some(el => el.scrollWidth > el.clientWidth + 2) ? "要確認" : "正常"}`
    ];
    body.replaceChildren();
    diagnosticLines.forEach((entry, index) => {
      body.append(document.createTextNode(String(entry)));
      if (index < diagnosticLines.length - 1) body.append(document.createElement("br"));
    });
  }

  function fitHeaderInputWidth(input) {
    if (!input) return;
    input.style.width = "";
    input.style.maxWidth = "";
    input.style.fontSize = "";
    input.style.letterSpacing = "";
  }

  function adjustHeaderFieldsNoWrap() {
    [headerDateTime, document.getElementById("disasterName"), document.getElementById("createdUnit")].forEach(fitHeaderInputWidth);
    setHeaderAdaptiveInputWidths();
    window.requestAnimationFrame(() => {
      applyHeaderWrapMode0231();
      updateTitleBarHeightForHeader();
      updateFixedHeaderDiagnostic();
    });
  }

  [document.getElementById("disasterName"), document.getElementById("createdUnit")].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", adjustHeaderFieldsNoWrap);
    el.addEventListener("change", adjustHeaderFieldsNoWrap);
  });
  window.addEventListener("resize", adjustHeaderFieldsNoWrap);
  window.addEventListener("orientationchange", adjustHeaderFieldsNoWrap);
  window.setTimeout(adjustHeaderFieldsNoWrap, 0);
  window.setTimeout(adjustHeaderFieldsNoWrap, 250);




  /* Build023.2: 指揮本部ヘッダー実測判定方式
     flex-wrap任せを廃止し、年月日・災害名・作成部隊・座標・グリッド番号の合計必要幅で
     1段／2段をG-Link側が明示的に判定する。 */
  function measureHeaderItemWidth0232(el) {
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.ceil(rect.width || el.scrollWidth || 0);
  }

  function calculateHeaderInputCh0232(value, minCh, maxCh) {
    const text = String(value || "").trim();
    const count = Array.from(text).length;
    return Math.max(minCh, Math.min(maxCh, Math.ceil(count * 1.05 + 3)));
  }

  function setHeaderAdaptiveInputWidths0232() {
    const root = document.documentElement;
    const disasterEl = document.getElementById("disasterName");
    const unitEl = document.getElementById("createdUnit");
    const disasterCh = calculateHeaderInputCh0232(disasterEl ? disasterEl.value : "", 8, 28);
    const unitCh = calculateHeaderInputCh0232(unitEl ? unitEl.value : "", 9, 30);
    root.style.setProperty("--header-disaster-input-w-0232", `${disasterCh}em`);
    root.style.setProperty("--header-unit-input-w-0232", `${unitCh}em`);
  }

  function applyHeaderLayoutMode0232() {
    const titleBar = document.getElementById("titleBar");
    const titleMain = document.querySelector(".titleMain");
    const headerFields = document.querySelector(".headerFields");
    const currentInfoPanel = document.getElementById("currentInfoPanel");
    if (!titleBar || !titleMain || !headerFields || !currentInfoPanel) return;

    titleBar.classList.remove("headerCompact0231", "headerCompact0232");

    // まず必ず1段候補で実測する。
    const barWidth = Math.floor(titleBar.clientWidth || window.innerWidth || 0);
    const cs = getComputedStyle(titleBar);
    const gap = parseFloat(cs.columnGap || cs.gap || "14") || 14;
    const titleWidth = measureHeaderItemWidth0232(titleMain);
    const fieldsWidth = Math.ceil(headerFields.scrollWidth || measureHeaderItemWidth0232(headerFields));
    const infoWidth = Math.ceil(currentInfoPanel.scrollWidth || measureHeaderItemWidth0232(currentInfoPanel));
    const neededWidth = titleWidth + fieldsWidth + infoWidth + gap * 2 + 100; // 左ツールバー余白込みの安全幅

    if (window.innerWidth <= 760 || neededWidth > barWidth) {
      titleBar.classList.add("headerCompact0232");
    }
  }

  function updateTitleBarHeightForHeader() {
    const titleBar = document.getElementById("titleBar");
    if (!titleBar) return;
    const height = Math.ceil(titleBar.getBoundingClientRect().height || 74);
    document.documentElement.style.setProperty("--fixed-titlebar-height", `${height}px`);
    if (typeof map !== "undefined" && map && typeof map.invalidateSize === "function") {
      window.setTimeout(() => map.invalidateSize(), 0);
    }
  }

  function updateFixedHeaderDiagnostic() {
    const body = document.getElementById("fixedHeaderDiagnosticBody");
    if (!body) return;
    const titleBar = document.getElementById("titleBar");
    const titleMain = document.querySelector(".titleMain");
    const headerFields = document.querySelector(".headerFields");
    const currentInfoPanel = document.getElementById("currentInfoPanel");
    const disasterEl = document.getElementById("disasterName");
    const unitEl = document.getElementById("createdUnit");
    const fields = [headerDateTime, disasterEl, unitEl].filter(Boolean);
    const line = (name, el) => {
      if (!el) return `${name}：取得不可`;
      return `${name}：表示幅 ${Math.round(el.getBoundingClientRect().width)}px / 内容幅 ${Math.round(el.scrollWidth)}px / 文字数 ${(el.value || el.textContent || "").length}`;
    };
    const barWidth = titleBar ? Math.round(titleBar.clientWidth) : 0;
    const titleWidth = measureHeaderItemWidth0232(titleMain);
    const fieldsWidth = headerFields ? Math.ceil(headerFields.scrollWidth) : 0;
    const infoWidth = currentInfoPanel ? Math.ceil(currentInfoPanel.scrollWidth) : 0;
    const gap = titleBar ? (parseFloat(getComputedStyle(titleBar).columnGap || "14") || 14) : 14;
    const needed = titleWidth + fieldsWidth + infoWidth + gap * 2 + 100;
    const diagnosticLines = [
      `Build：023.2 指揮本部ヘッダー実測判定方式`,
      `画面幅：${window.innerWidth}px`,
      `タイトルバー表示幅：${barWidth}px`,
      `必要幅（タイトル＋3項目＋座標＋グリッド）：${Math.round(needed)}px`,
      `表示モード：${titleBar && titleBar.classList.contains("headerCompact0232") ? "2段" : "1段"}`,
      `判定：${needed <= barWidth ? "1段で収まる" : "2段が必要"}`,
      line("年月日", headerDateTime),
      line("災害名", disasterEl),
      line("作成部隊", unitEl),
      line("座標", currentInfoPanel),
      `切れ判定：${fields.some(el => el.scrollWidth > el.clientWidth + 2) ? "要確認" : "正常"}`,
      `座標形式：${coordinateType === "dms" ? "60進法" : "10進法"}`,
      `座標欄：ラベル余白最小・数値右揃え`,
      `ヘッダー配置：左寄せ`,
      `グリッド線色：${gridLineSettings.color}`
    ];
    body.replaceChildren();
    diagnosticLines.forEach((entry, index) => {
      body.append(document.createTextNode(String(entry)));
      if (index < diagnosticLines.length - 1) body.append(document.createElement("br"));
    });
  }

  function adjustHeaderFieldsNoWrap() {
    [headerDateTime, document.getElementById("disasterName"), document.getElementById("createdUnit")].forEach(fitHeaderInputWidth);
    setHeaderAdaptiveInputWidths0232();
    window.requestAnimationFrame(() => {
      applyHeaderLayoutMode0232();
      updateTitleBarHeightForHeader();
      updateFixedHeaderDiagnostic();
    });
  }

  window.addEventListener("resize", adjustHeaderFieldsNoWrap);
  window.addEventListener("orientationchange", adjustHeaderFieldsNoWrap);
  window.setTimeout(adjustHeaderFieldsNoWrap, 0);
  window.setTimeout(adjustHeaderFieldsNoWrap, 250);
  window.setTimeout(adjustHeaderFieldsNoWrap, 1000);



  /* Build023.3: 指揮本部ヘッダー 1段固定・全体比例縮小方式
     2段折返しの判定を廃止し、ヘッダー情報全体を scale() で縮小して必ず1段に収める。 */
  function calculateHeaderInputCh0233(value, minCh, maxCh) {
    const text = String(value || "").trim();
    const count = Array.from(text).length;
    return Math.max(minCh, Math.min(maxCh, Math.ceil(count * 1.05 + 3)));
  }

  function setHeaderAdaptiveInputWidths0233() {
    const root = document.documentElement;
    const disasterEl = document.getElementById("disasterName");
    const unitEl = document.getElementById("createdUnit");
    const disasterCh = calculateHeaderInputCh0233(disasterEl ? disasterEl.value : "", 8, 28);
    const unitCh = calculateHeaderInputCh0233(unitEl ? unitEl.value : "", 9, 30);
    root.style.setProperty("--header-disaster-input-w-0233", `${disasterCh}em`);
    root.style.setProperty("--header-unit-input-w-0233", `${unitCh}em`);
  }

  function applyHeaderScaleLayout0233() {
    const root = document.documentElement;
    const titleBar = document.getElementById("titleBar");
    const titleMain = document.querySelector(".titleMain");
    const headerDataWrap = document.getElementById("headerDataWrap");
    if (!titleBar || !titleMain || !headerDataWrap) return;

    titleBar.classList.remove("headerCompact0231", "headerCompact0232");

    // いったん原寸で必要幅を計測する。
    root.style.setProperty("--header-scale-0233", "1");
    headerDataWrap.style.transform = "scale(1)";

    const barWidth = Math.floor(titleBar.clientWidth || window.innerWidth || 0);
    const titleRect = titleMain.getBoundingClientRect();
    const titleWidth = Math.ceil(titleRect.width || 330);
    const titleGap = parseFloat(getComputedStyle(titleBar).columnGap || getComputedStyle(titleBar).gap || "14") || 14;
    const dataWidth = Math.ceil(headerDataWrap.scrollWidth || headerDataWrap.getBoundingClientRect().width || 0);
    const safeMargin = 18;
    const available = Math.max(180, barWidth - titleWidth - titleGap - safeMargin);
    const scale = Math.max(0.42, Math.min(1, available / Math.max(1, dataWidth)));

    root.style.setProperty("--header-scale-0233", String(scale));
    updateTitleBarHeightForHeader();
  }

  function updateFixedHeaderDiagnostic() {
    const body = document.getElementById("fixedHeaderDiagnosticBody");
    if (!body) return;
    const titleBar = document.getElementById("titleBar");
    const titleMain = document.querySelector(".titleMain");
    const headerDataWrap = document.getElementById("headerDataWrap");
    const disasterEl = document.getElementById("disasterName");
    const unitEl = document.getElementById("createdUnit");
    const scaleText = getComputedStyle(document.documentElement).getPropertyValue("--header-scale-0233").trim() || "1";
    const scale = Number(scaleText) || 1;
    const line = (name, el) => {
      if (!el) return `${name}：取得不可`;
      return `${name}：表示幅 ${Math.round(el.getBoundingClientRect().width)}px / 内容幅 ${Math.round(el.scrollWidth)}px / 文字数 ${(el.value || el.textContent || "").length}`;
    };
    const barWidth = titleBar ? Math.round(titleBar.clientWidth) : 0;
    const titleWidth = titleMain ? Math.round(titleMain.getBoundingClientRect().width) : 0;
    const dataRawWidth = headerDataWrap ? Math.round(headerDataWrap.scrollWidth) : 0;
    const dataScaledWidth = Math.round(dataRawWidth * scale);
    const diagnosticLines = [
      `Build：023.4 指揮本部ヘッダー左寄せ・座標表示最終調整`,
      `画面幅：${window.innerWidth}px`,
      `タイトルバー表示幅：${barWidth}px`,
      `タイトル幅：${titleWidth}px`,
      `ヘッダー情報原寸幅：${dataRawWidth}px`,
      `ヘッダー情報縮小後幅：${dataScaledWidth}px`,
      `縮小率：${Math.round(scale * 100)}%`,
      `表示モード：1段固定`,
      line("年月日", headerDateTime),
      line("災害名", disasterEl),
      line("作成部隊", unitEl),
      line("座標・グリッド", headerDataWrap),
      `座標形式：${coordinateType === "dms" ? "60進法" : "10進法"}`,
      `座標欄：ラベル余白最小・数値右揃え`,
      `ヘッダー配置：左寄せ`,
      `グリッド線色：${gridLineSettings.color}`
    ];
    body.replaceChildren();
    diagnosticLines.forEach((entry, index) => {
      body.append(document.createTextNode(String(entry)));
      if (index < diagnosticLines.length - 1) body.append(document.createElement("br"));
    });
  }

  function adjustHeaderFieldsNoWrap() {
    [headerDateTime, document.getElementById("disasterName"), document.getElementById("createdUnit")].forEach(fitHeaderInputWidth);
    setHeaderAdaptiveInputWidths0233();
    window.requestAnimationFrame(() => {
      applyHeaderScaleLayout0233();
      updateFixedHeaderDiagnostic();
    });
  }

  [document.getElementById("disasterName"), document.getElementById("createdUnit")].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", adjustHeaderFieldsNoWrap);
    el.addEventListener("change", adjustHeaderFieldsNoWrap);
  });
  window.addEventListener("resize", adjustHeaderFieldsNoWrap);
  window.addEventListener("orientationchange", adjustHeaderFieldsNoWrap);
  window.setTimeout(adjustHeaderFieldsNoWrap, 0);
  window.setTimeout(adjustHeaderFieldsNoWrap, 250);
  window.setTimeout(adjustHeaderFieldsNoWrap, 1000);



  // Version2026.08.03 Build1730: ハザード機能 第2段階（詳細分類・.glink保存復元）
  const hazardConfig = {
    flood: {
      label: "洪水・内水",
      button: document.getElementById("hazardFloodBtn"),
      legend: document.getElementById("hazardFloodLegend"),
      layers: [
        { key: "flood", checkbox: document.getElementById("hazardFloodDetail"), name: "洪水浸水想定区域", url: "https://disaportaldata.gsi.go.jp/raster/01_flood_l2_shinsuishin_data/{z}/{x}/{y}.png", minZoom: 2, maxZoom: 17 },
        { key: "inlandFlood", checkbox: document.getElementById("hazardInlandDetail"), name: "内水浸水想定区域", url: "https://disaportaldata.gsi.go.jp/raster/02_naisui_data/{z}/{x}/{y}.png", minZoom: 2, maxZoom: 17 }
      ]
    },
    landslide: {
      label: "土砂災害",
      button: document.getElementById("hazardLandslideBtn"),
      legend: document.getElementById("hazardLandslideLegend"),
      layers: [
        { key: "debrisFlow", checkbox: document.getElementById("hazardDebrisDetail"), name: "土石流", url: "https://disaportaldata.gsi.go.jp/raster/05_dosekiryukeikaikuiki/{z}/{x}/{y}.png", minZoom: 2, maxZoom: 17 },
        { key: "steepSlope", checkbox: document.getElementById("hazardSlopeDetail"), name: "急傾斜地の崩壊", url: "https://disaportaldata.gsi.go.jp/raster/05_kyukeishakeikaikuiki/{z}/{x}/{y}.png", minZoom: 2, maxZoom: 17 },
        { key: "landslide", checkbox: document.getElementById("hazardLandslideDetail"), name: "地すべり", url: "https://disaportaldata.gsi.go.jp/raster/05_jisuberikeikaikuiki/{z}/{x}/{y}.png", minZoom: 2, maxZoom: 17 }
      ]
    },
    tsunami: {
      label: "津波",
      button: document.getElementById("hazardTsunamiBtn"),
      legend: document.getElementById("hazardTsunamiLegend"),
      layers: [
        { key: "tsunami", checkbox: null, name: "津波浸水想定", url: "https://disaportaldata.gsi.go.jp/raster/04_tsunami_newlegend_data/{z}/{x}/{y}.png", minZoom: 2, maxZoom: 17 }
      ]
    }
  };
  const hazardOpacityRange = document.getElementById("hazardOpacityRange");
  const hazardOpacityValue = document.getElementById("hazardOpacityValue");
  const hazardLegendVisible = document.getElementById("hazardLegendVisible");
  const hazardStatusText = document.getElementById("hazardStatusText");
  const hazardMapAttribution = document.getElementById("hazardMapAttribution");
  const hazardLegendDock = document.getElementById("hazardLegendDock");
  const hazardLayerInstances = {};
  const activeHazardLayers = new Set();
  const closedHazardLegends = new Set();

  if (!map.getPane("hazardPane")) {
    map.createPane("hazardPane");
    map.getPane("hazardPane").style.zIndex = "350";
    map.getPane("hazardPane").style.pointerEvents = "none";
  }

  Object.values(hazardConfig).forEach(config => {
    config.layers.forEach(item => {
      hazardLayerInstances[item.key] = L.tileLayer(item.url, {
        pane: "hazardPane",
        minZoom: item.minZoom,
        maxNativeZoom: item.maxZoom,
        maxZoom: 20,
        opacity: Number(hazardOpacityRange?.value || 60) / 100,
        crossOrigin: true,
        errorTileUrl: ""
      });
    });
  });

  function isHazardCategoryActive(config) {
    return config.layers.some(item => activeHazardLayers.has(item.key));
  }

  function isHazardCategoryFullyActive(config) {
    return config.layers.every(item => activeHazardLayers.has(item.key));
  }

  function updateHazardUi() {
    Object.values(hazardConfig).forEach(config => {
      const active = isHazardCategoryActive(config);
      const full = isHazardCategoryFullyActive(config);
      if (config.button) {
        config.button.classList.toggle("is-active", active);
        config.button.classList.toggle("is-partial", active && !full);
        config.button.setAttribute("aria-pressed", full ? "true" : "false");
      }
      config.layers.forEach(item => {
        if (item.checkbox) item.checkbox.checked = activeHazardLayers.has(item.key);
      });
      if (config.legend) {
        config.legend.hidden = !(active && hazardLegendVisible?.checked && !closedHazardLegends.has(Object.keys(hazardConfig).find(key => hazardConfig[key] === config)));
      }
    });
    const labels = [];
    Object.values(hazardConfig).forEach(config => {
      const selected = config.layers.filter(item => activeHazardLayers.has(item.key)).map(item => item.name);
      if (selected.length) labels.push(selected.join("・"));
    });
    if (hazardStatusText) hazardStatusText.textContent = labels.length ? `表示中：${labels.join("、")}` : "ハザードは選択されていません。";
    if (hazardMapAttribution) hazardMapAttribution.hidden = labels.length === 0;
  }

  function setHazardLayerActive(layerKey, shouldActivate, options = {}) {
    const layer = hazardLayerInstances[layerKey];
    if (!layer) return;
    if (shouldActivate) {
      activeHazardLayers.add(layerKey);
      if (!map.hasLayer(layer)) layer.addTo(map);
    } else {
      activeHazardLayers.delete(layerKey);
      if (map.hasLayer(layer)) map.removeLayer(layer);
    }
    if (!options.skipUi) updateHazardUi();
  }

  function setHazardCategoryActive(categoryKey, shouldActivate) {
    const config = hazardConfig[categoryKey];
    if (!config) return;
    if (shouldActivate) closedHazardLegends.delete(categoryKey);
    config.layers.forEach(item => setHazardLayerActive(item.key, shouldActivate, { skipUi: true }));
    updateHazardUi();
  }

  function getHazardSettings() {
    const dockRect = hazardLegendDock?.getBoundingClientRect();
    const mapRect = document.getElementById("map")?.getBoundingClientRect();
    return {
      layers: Object.fromEntries(Object.keys(hazardLayerInstances).map(key => [key, activeHazardLayers.has(key)])),
      opacity: Math.max(0.1, Math.min(1, Number(hazardOpacityRange?.value || 60) / 100)),
      legendVisible: !!hazardLegendVisible?.checked,
      closedLegends: Array.from(closedHazardLegends),
      legendPosition: (dockRect && mapRect) ? { left: Math.round(dockRect.left - mapRect.left), top: Math.round(dockRect.top - mapRect.top) } : null
    };
  }

  function applyHazardSettings(settings = {}) {
    const layerSettings = settings.layers || settings;
    Object.keys(hazardLayerInstances).forEach(key => setHazardLayerActive(key, layerSettings?.[key] === true, { skipUi: true }));
    const opacity = Number.isFinite(Number(settings.opacity)) ? Math.max(0.1, Math.min(1, Number(settings.opacity))) : 0.6;
    if (hazardOpacityRange) hazardOpacityRange.value = String(Math.round(opacity * 100));
    if (hazardOpacityValue) hazardOpacityValue.textContent = String(Math.round(opacity * 100));
    Object.values(hazardLayerInstances).forEach(layer => layer.setOpacity(opacity));
    if (hazardLegendVisible) hazardLegendVisible.checked = settings.legendVisible !== false;
    closedHazardLegends.clear();
    (Array.isArray(settings.closedLegends) ? settings.closedLegends : []).forEach(key => closedHazardLegends.add(key));
    if (hazardLegendDock && settings.legendPosition && Number.isFinite(Number(settings.legendPosition.left)) && Number.isFinite(Number(settings.legendPosition.top))) {
      hazardLegendDock.style.left = `${Math.max(0, Number(settings.legendPosition.left))}px`;
      hazardLegendDock.style.top = `${Math.max(0, Number(settings.legendPosition.top))}px`;
      hazardLegendDock.style.right = "auto";
      hazardLegendDock.style.bottom = "auto";
    }
    updateHazardUi();
  }

  Object.entries(hazardConfig).forEach(([categoryKey, config]) => {
    config.button?.addEventListener("click", () => setHazardCategoryActive(categoryKey, !isHazardCategoryFullyActive(config)));
    config.layers.forEach(item => item.checkbox?.addEventListener("change", () => {
      if (item.checkbox.checked) closedHazardLegends.delete(categoryKey);
      setHazardLayerActive(item.key, item.checkbox.checked);
    }));
    config.legend?.querySelector(".hazardLegendClose")?.addEventListener("click", () => {
      closedHazardLegends.add(categoryKey);
      updateHazardUi();
    });
  });

  hazardOpacityRange?.addEventListener("input", () => {
    const opacity = Number(hazardOpacityRange.value) / 100;
    if (hazardOpacityValue) hazardOpacityValue.textContent = String(hazardOpacityRange.value);
    Object.values(hazardLayerInstances).forEach(layer => layer.setOpacity(opacity));
  });
  hazardLegendVisible?.addEventListener("change", () => {
    if (hazardLegendVisible.checked) closedHazardLegends.clear();
    updateHazardUi();
  });

  if (hazardLegendDock) {
    hazardLegendDock.classList.add("is-draggable");
    let dragState = null;
    hazardLegendDock.addEventListener("pointerdown", event => {
      if (event.target.closest("button")) return;
      const rect = hazardLegendDock.getBoundingClientRect();
      const mapRect = document.getElementById("map")?.getBoundingClientRect();
      if (!mapRect) return;
      dragState = { dx: event.clientX - rect.left, dy: event.clientY - rect.top, mapRect };
      hazardLegendDock.classList.add("is-dragging");
      hazardLegendDock.setPointerCapture?.(event.pointerId);
    });
    hazardLegendDock.addEventListener("pointermove", event => {
      if (!dragState) return;
      const maxLeft = Math.max(0, dragState.mapRect.width - hazardLegendDock.offsetWidth);
      const maxTop = Math.max(0, dragState.mapRect.height - hazardLegendDock.offsetHeight);
      const left = Math.max(0, Math.min(maxLeft, event.clientX - dragState.mapRect.left - dragState.dx));
      const top = Math.max(0, Math.min(maxTop, event.clientY - dragState.mapRect.top - dragState.dy));
      hazardLegendDock.style.left = `${Math.round(left)}px`;
      hazardLegendDock.style.top = `${Math.round(top)}px`;
      hazardLegendDock.style.right = "auto";
      hazardLegendDock.style.bottom = "auto";
    });
    const finishDrag = () => { dragState = null; hazardLegendDock.classList.remove("is-dragging"); };
    hazardLegendDock.addEventListener("pointerup", finishDrag);
    hazardLegendDock.addEventListener("pointercancel", finishDrag);
  }

  window.gLinkGetHazardSettings = getHazardSettings;
  window.gLinkApplyHazardSettings = applyHazardSettings;
  updateHazardUi();

  console.log("固定表示モード：G-Link Standard Version1.6 Build026.0-RESTORE-COMPLETE");
  console.log(session);
 
});
