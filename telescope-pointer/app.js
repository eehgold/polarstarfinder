"use strict";

const CALIBRATION_STORAGE_KEY = "telescope-pointer-calibration-v2";
const UI_SESSION_STORAGE_KEY = "telescope-pointer-ui-v1";
const THROTTLE_MS = 10;
const SMOOTHING_WINDOW = 5;
const GUIDANCE_REFRESH_MS = 1000;
const STABILITY_WINDOW = 12;
const STABILITY_PITCH_ROLL_THRESHOLD = 0.35;
const STABILITY_YAW_THRESHOLD = 1.1;
const STABILITY_HOLD_MS = 1200;
const CLOSE_MODE_THRESHOLD = 1.5;
const CLOSE_MODE_EXIT_THRESHOLD = 2.5;
const LOCK_READY_THRESHOLD = 0.4;
const POLARIS_RA_DEGREES = 37.95456067;
const POLARIS_DEC_DEGREES = 89.26410897;
const persistedUi = loadUiSession();

// Centralise l'état pour garder la calibration et les dernières mesures cohérentes.
const state = {
  platform: detectPlatform(),
  permissionGranted: false,
  sensorSupported: "DeviceOrientationEvent" in window,
  sensorActive: false,
  lastProcessedAt: 0,
  samples: {
    alpha: [],
    beta: [],
    gamma: [],
    pitch: [],
    roll: [],
    yaw: [],
  },
  filtered: null,
  calibration: loadCalibration(),
  wakeLockSentinel: null,
  wakeLockRequested: persistedUi.wakeLockPreferred,
  audio: {
    enabled: false,
    preferred: persistedUi.audioEnabled,
    context: null,
    nextBeepAt: 0,
    lastErrorDegrees: null,
    supported:
      typeof window.AudioContext !== "undefined" ||
      typeof window.webkitAudioContext !== "undefined",
  },
  location: {
    latitude: persistedUi.location.latitude,
    longitude: persistedUi.location.longitude,
    source: persistedUi.location.source,
    timestamp: persistedUi.location.timestamp,
    error: null,
  },
  ui: persistedUi,
  stability: defaultStabilityState(),
  flow: {
    currentStep: "sensors",
    pendingCalibration: null,
    closeModeActive: false,
  },
};

const elements = {
  activateSensorsBtn: document.getElementById("activateSensorsBtn"),
  permissionHint: document.getElementById("permissionHint"),
  permissionStatus: document.getElementById("permissionStatus"),
  platformBadge: document.getElementById("platformBadge"),
  secureContextBadge: document.getElementById("secureContextBadge"),
  sensorStateBadge: document.getElementById("sensorStateBadge"),
  orientationWarning: document.getElementById("orientationWarning"),
  alphaValue: document.getElementById("alphaValue"),
  betaValue: document.getElementById("betaValue"),
  gammaValue: document.getElementById("gammaValue"),
  absoluteValue: document.getElementById("absoluteValue"),
  pitchValue: document.getElementById("pitchValue"),
  rollValue: document.getElementById("rollValue"),
  yawValue: document.getElementById("yawValue"),
  updateRateValue: document.getElementById("updateRateValue"),
  calibrateHorizontalBtn: document.getElementById("calibrateHorizontalBtn"),
  calibrateNorthBtn: document.getElementById("calibrateNorthBtn"),
  confirmMountBtn: document.getElementById("confirmMountBtn"),
  confirmFinderBtn: document.getElementById("confirmFinderBtn"),
  resetCalibrationBtn: document.getElementById("resetCalibrationBtn"),
  calibrationSummary: document.getElementById("calibrationSummary"),
  useLocationBtn: document.getElementById("useLocationBtn"),
  audioGuidanceBtn: document.getElementById("audioGuidanceBtn"),
  latitudeInput: document.getElementById("latitudeInput"),
  longitudeInput: document.getElementById("longitudeInput"),
  locationStatus: document.getElementById("locationStatus"),
  polarisMeta: document.getElementById("polarisMeta"),
  targetAltitudeValue: document.getElementById("targetAltitudeValue"),
  targetAzimuthValue: document.getElementById("targetAzimuthValue"),
  currentAltitudeValue: document.getElementById("currentAltitudeValue"),
  currentAzimuthValue: document.getElementById("currentAzimuthValue"),
  lstValue: document.getElementById("lstValue"),
  locationValue: document.getElementById("locationValue"),
  altitudeDirection: document.getElementById("altitudeDirection"),
  altitudeDelta: document.getElementById("altitudeDelta"),
  azimuthDirection: document.getElementById("azimuthDirection"),
  azimuthDelta: document.getElementById("azimuthDelta"),
  headingNeedle: document.getElementById("headingNeedle"),
  guidanceArrow: document.getElementById("guidanceArrow"),
  fullscreenBtn: document.getElementById("fullscreenBtn"),
  wakeLockBtn: document.getElementById("wakeLockBtn"),
  wakeLockStatus: document.getElementById("wakeLockStatus"),
  audioStatus: document.getElementById("audioStatus"),
  flowStepBadge: document.getElementById("flowStepBadge"),
  stabilityBadge: document.getElementById("stabilityBadge"),
  flowHint: document.getElementById("flowHint"),
  eq2Hint: document.getElementById("eq2Hint"),
  closeModeBanner: document.getElementById("closeModeBanner"),
  closeModeText: document.getElementById("closeModeText"),
  calibrationDetails: document.getElementById("calibrationDetails"),
  rawDataDetails: document.getElementById("rawDataDetails"),
  processHorizontal: document.getElementById("processHorizontal"),
  processNorth: document.getElementById("processNorth"),
  processMount: document.getElementById("processMount"),
  processFinder: document.getElementById("processFinder"),
  processHorizontalState: document.getElementById("processHorizontalState"),
  processNorthState: document.getElementById("processNorthState"),
  processMountState: document.getElementById("processMountState"),
  processFinderState: document.getElementById("processFinderState"),
};

init();

function init() {
  syncLocationInputs();
  syncDetailsPanels();
  renderPlatformState();
  renderLocationStatus();
  renderAudioStatus();
  renderWakeLockStatus();
  renderCalibrationSummary();
  renderFlowState();
  renderGuidance(null);
  updateOrientationWarning();
  bindEvents();
  startGuidanceRefreshLoop();
  requestGeolocationOnLoad();

  if (!window.isSecureContext) {
    setPermissionStatus(
      "Cette page doit etre ouverte en HTTPS pour un acces capteurs fiable.",
      true
    );
  }

  if (!state.sensorSupported) {
    setPermissionStatus(
      "Votre navigateur n’expose pas l’API DeviceOrientation.",
      true
    );
    elements.sensorStateBadge.textContent = "Capteurs absents";
  }
}

function bindEvents() {
  elements.activateSensorsBtn.addEventListener("click", activateSensors);
  elements.calibrateHorizontalBtn.addEventListener(
    "click",
    handleHorizontalCalibration
  );
  elements.calibrateNorthBtn.addEventListener("click", handleNorthCalibration);
  elements.confirmMountBtn.addEventListener("click", handleMountConfirmation);
  elements.confirmFinderBtn.addEventListener("click", handleFinderConfirmation);
  elements.resetCalibrationBtn.addEventListener("click", resetCalibration);
  elements.useLocationBtn.addEventListener("click", requestUserLocation);
  elements.audioGuidanceBtn.addEventListener("click", toggleAudioGuidance);
  elements.latitudeInput.addEventListener("input", handleManualLocationInput);
  elements.longitudeInput.addEventListener("input", handleManualLocationInput);
  elements.fullscreenBtn.addEventListener("click", toggleFullscreen);
  elements.wakeLockBtn.addEventListener("click", toggleWakeLock);
  elements.calibrationDetails.addEventListener("toggle", handleDetailsToggle);
  elements.rawDataDetails.addEventListener("toggle", handleDetailsToggle);
  window.addEventListener("resize", updateOrientationWarning);
  window.addEventListener("orientationchange", updateOrientationWarning);
  document.addEventListener("visibilitychange", handleVisibilityChange);
}

function startGuidanceRefreshLoop() {
  window.setInterval(() => {
    renderGuidance(getCorrectedOrientation());
  }, GUIDANCE_REFRESH_MS);
}

function requestGeolocationOnLoad() {
  if (!("geolocation" in navigator) || !window.isSecureContext) {
    renderLocationStatus();
    return;
  }

  requestUserLocation({ silent: true });
}

function requestUserLocation(options = {}) {
  if (!("geolocation" in navigator)) {
    state.location.error = "Géolocalisation indisponible sur ce navigateur.";
    renderLocationStatus();
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (position) => {
      state.location.latitude = position.coords.latitude;
      state.location.longitude = position.coords.longitude;
      state.location.source = "gps";
      state.location.timestamp = Date.now();
      state.location.error = null;
      persistUiSession();
      syncLocationInputs();
      renderLocationStatus();
      renderGuidance(getCorrectedOrientation());
    },
    (error) => {
      state.location.source = "manual";
      state.location.error = describeGeolocationError(error);
      renderLocationStatus();
      if (!options.silent) {
        setPermissionStatus(
          "Position non récupérée. Les champs manuels restent disponibles.",
          true
        );
      }
    },
    {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 60000,
    }
  );
}

function handleManualLocationInput() {
  state.location.latitude = parseLatitude();
  state.location.longitude = parseLongitude();
  state.location.source = "manual";
  state.location.timestamp = null;
  state.location.error = null;
  persistUiSession();
  renderLocationStatus();
  renderGuidance(getCorrectedOrientation());
}

async function activateSensors() {
  if (!state.sensorSupported) {
    setPermissionStatus(
      "Capteurs introuvables sur cet appareil ou ce navigateur.",
      true
    );
    return;
  }

  try {
    const permission = await requestOrientationPermissionIfNeeded();
    if (permission !== "granted") {
      setPermissionStatus(
        "Permission refusée. Vérifiez les réglages du navigateur puis réessayez.",
        true
      );
      return;
    }

    state.permissionGranted = true;
    startOrientationListener();
    renderFlowState();
    setPermissionStatus("Capteurs activés. Bougez le téléphone.", false);
  } catch (error) {
    setPermissionStatus(
      `Impossible d’activer les capteurs: ${error.message}`,
      true
    );
  }
}

async function requestOrientationPermissionIfNeeded() {
  if (
    typeof DeviceOrientationEvent !== "undefined" &&
    typeof DeviceOrientationEvent.requestPermission === "function"
  ) {
    if (!window.isSecureContext) {
      throw new Error(
        "Safari iOS requiert souvent HTTPS pour exposer les capteurs."
      );
    }

    const response = await DeviceOrientationEvent.requestPermission();
    return response;
  }

  return "granted";
}

function startOrientationListener() {
  if (state.sensorActive) {
    return;
  }

  window.addEventListener("deviceorientation", handleOrientation, true);
  state.sensorActive = true;
  elements.sensorStateBadge.textContent = "Écoute active";
  renderFlowState();
}

function handleOrientation(event) {
  const now = performance.now();
  if (now - state.lastProcessedAt < THROTTLE_MS) {
    return;
  }

  if (
    event.alpha === null &&
    event.beta === null &&
    event.gamma === null
  ) {
    setPermissionStatus(
      "Les capteurs sont activés mais aucune donnée n’arrive.",
      true
    );
    return;
  }

  state.lastProcessedAt = now;

  const raw = {
    alpha: normalize360(event.alpha ?? 0),
    beta: clampSignedAngle(event.beta ?? 0),
    gamma: clampSignedAngle(event.gamma ?? 0),
    absolute: typeof event.absolute === "boolean" ? event.absolute : null,
  };

  // Pour ce MVP, pitch/roll/yaw restent des projections simples des angles natifs.
  const estimated = {
    pitch: clampSignedAngle(raw.beta),
    roll: clampSignedAngle(raw.gamma),
    yaw: normalize360(raw.alpha),
  };

  pushSample("alpha", raw.alpha, true);
  pushSample("beta", raw.beta);
  pushSample("gamma", raw.gamma);
  pushSample("pitch", estimated.pitch);
  pushSample("roll", estimated.roll);
  pushSample("yaw", estimated.yaw, true);

  state.filtered = {
    alpha: averageSamples(state.samples.alpha, true),
    beta: averageSamples(state.samples.beta),
    gamma: averageSamples(state.samples.gamma),
    absolute: raw.absolute,
    pitch: averageSamples(state.samples.pitch),
    roll: averageSamples(state.samples.roll),
    yaw: averageSamples(state.samples.yaw, true),
  };

  updateStabilityState(state.filtered);
  processPendingCalibration();
  updateSensorReadout(state.filtered);
  renderFlowState();
  renderGuidance(getCorrectedOrientation());
}

function pushSample(key, value, circular = false) {
  const bucket = state.samples[key];
  bucket.push(circular ? normalize360(value) : value);
  if (bucket.length > SMOOTHING_WINDOW) {
    bucket.shift();
  }
}

function averageSamples(values, circular = false) {
  if (!values.length) {
    return null;
  }

  if (!circular) {
    const total = values.reduce((sum, value) => sum + value, 0);
    return total / values.length;
  }

  // Les angles circulaires se moyennent dans le plan trigonométrique pour éviter 359/1 = 180.
  const radians = values.map((value) => (value * Math.PI) / 180);
  const sinTotal = radians.reduce((sum, value) => sum + Math.sin(value), 0);
  const cosTotal = radians.reduce((sum, value) => sum + Math.cos(value), 0);
  return normalize360((Math.atan2(sinTotal, cosTotal) * 180) / Math.PI);
}

function updateSensorReadout(filtered) {
  elements.alphaValue.textContent = formatDegrees(filtered.alpha);
  elements.betaValue.textContent = formatDegrees(filtered.beta);
  elements.gammaValue.textContent = formatDegrees(filtered.gamma);
  elements.absoluteValue.textContent =
    filtered.absolute === null ? "n/a" : filtered.absolute ? "true" : "false";
  elements.pitchValue.textContent = formatDegrees(filtered.pitch);
  elements.rollValue.textContent = formatDegrees(filtered.roll);
  elements.yawValue.textContent = formatDegrees(filtered.yaw);
  elements.sensorStateBadge.textContent = "Flux live";
}

function getCorrectedOrientation() {
  if (
    !state.filtered ||
    !state.calibration.horizontal.savedAt ||
    !state.calibration.north.savedAt ||
    !state.calibration.mount.savedAt
  ) {
    return null;
  }

  const horizontal = state.calibration.horizontal;
  const mount = state.calibration.mount;
  const finder = state.calibration.finder;
  const north = state.calibration.north;

  // Les offsets sont appliqués dans l'ordre de la procédure de calibration.
  const pitch = clampSignedAngle(
    state.filtered.pitch - horizontal.pitch - mount.pitch - finder.pitch
  );
  const roll = clampSignedAngle(
    state.filtered.roll - horizontal.roll - mount.roll - finder.roll
  );
  const yaw = normalize360(
    state.filtered.yaw - north.yaw - finder.yaw
  );

  return { pitch, roll, yaw };
}

function handleHorizontalCalibration() {
  armCalibrationStep("horizontal");
}

function handleNorthCalibration() {
  armCalibrationStep("north");
}

function handleMountConfirmation() {
  armCalibrationStep("mount");
}

function handleFinderConfirmation() {
  armCalibrationStep("finder");
}

function resetCalibration() {
  state.calibration = defaultCalibration();
  state.flow.pendingCalibration = null;
  saveCalibration();
  renderCalibrationSummary();
  renderFlowState();
  renderGuidance(getCorrectedOrientation());
  setPermissionStatus("Calibration réinitialisée.", false);
}

function ensureFilteredData() {
  if (!state.filtered) {
    setPermissionStatus(
      "Aucune donnée capteur exploitable. Activez les capteurs d’abord.",
      true
    );
    return false;
  }

  return true;
}

function renderCalibrationSummary() {
  const horizontal = summarizeStep(
    "1. Table horizontale",
    state.calibration.horizontal.savedAt,
    `pitch ${formatDegrees(state.calibration.horizontal.pitch)}, roll ${formatDegrees(
      state.calibration.horizontal.roll
    )}`
  );
  const north = summarizeStep(
    "2. Nord sur table",
    state.calibration.north.savedAt,
    `yaw ${formatDegrees(state.calibration.north.yaw)}`
  );
  const mount = summarizeStep(
    "3. Téléphone sur le tube, tube horizontal",
    state.calibration.mount.savedAt,
    `pitch ${formatDegrees(state.calibration.mount.pitch)}, roll ${formatDegrees(
      state.calibration.mount.roll
    )}`
  );
  const finder = summarizeStep(
    "4. Polaris dans le viseur",
    state.calibration.finder.savedAt,
    `pitch ${formatDegrees(state.calibration.finder.pitch)}, yaw ${formatDegrees(
      state.calibration.finder.yaw
    )}`
  );

  elements.calibrationSummary.innerHTML = `
    <p>${horizontal}</p>
    <p>${north}</p>
    <p>${mount}</p>
    <p>${finder}</p>
  `;
}

function armCalibrationStep(step) {
  if (!ensureFilteredData()) {
    return;
  }

  const currentStep = deriveCurrentStep();
  const stepAllowed =
    currentStep === step || (currentStep === "guide" && step === "finder");
  if (!stepAllowed) {
    renderFlowState();
    return;
  }

  if (isStableLongEnough()) {
    commitCalibrationStep(step);
    return;
  }

  state.flow.pendingCalibration = {
    step,
    requestedAt: Date.now(),
  };
  renderFlowState();
  setPermissionStatus(
    "Tenez le telephone immobile. La validation partira automatiquement quand la mesure sera stable.",
    false
  );
}

function processPendingCalibration() {
  const pending = state.flow.pendingCalibration;
  if (!pending || !isStableLongEnough()) {
    return;
  }

  commitCalibrationStep(pending.step);
}

function commitCalibrationStep(step) {
  if (!ensureFilteredData()) {
    return;
  }

  if (step === "horizontal") {
    state.calibration.horizontal.pitch = state.filtered.pitch;
    state.calibration.horizontal.roll = state.filtered.roll;
    state.calibration.horizontal.savedAt = new Date().toISOString();
  } else if (step === "north") {
    state.calibration.north.yaw = normalize360(state.filtered.yaw);
    state.calibration.north.savedAt = new Date().toISOString();
  } else if (step === "mount") {
    const horizontal = state.calibration.horizontal;
    state.calibration.mount.pitch = clampSignedAngle(
      state.filtered.pitch - horizontal.pitch
    );
    state.calibration.mount.roll = clampSignedAngle(
      state.filtered.roll - horizontal.roll
    );
    state.calibration.mount.savedAt = new Date().toISOString();
  } else if (step === "finder") {
    const polaris = computePolarisHorizontalCoordinates(
      parseLatitude(),
      parseLongitude(),
      new Date()
    );
    const horizontal = state.calibration.horizontal;
    const mount = state.calibration.mount;
    const north = state.calibration.north;
    const leveledPitch = clampSignedAngle(
      state.filtered.pitch - horizontal.pitch - mount.pitch
    );
    const leveledRoll = clampSignedAngle(
      state.filtered.roll - horizontal.roll - mount.roll
    );
    const leveledYaw = normalize360(state.filtered.yaw - north.yaw);
    state.calibration.finder.pitch = clampSignedAngle(
      leveledPitch - polaris.altitude
    );
    state.calibration.finder.roll = leveledRoll;
    state.calibration.finder.yaw = normalize360(leveledYaw - polaris.azimuth);
    state.calibration.finder.savedAt = new Date().toISOString();
  }

  state.flow.pendingCalibration = null;
  saveCalibration();
  renderCalibrationSummary();
  renderFlowState();
  renderGuidance(getCorrectedOrientation());
  setPermissionStatus(`${labelForStep(step)} validé automatiquement.`, false);
}

function summarizeStep(label, savedAt, detail) {
  if (!savedAt) {
    return `<strong>${label}</strong>: non défini`;
  }

  return `<strong>${label}</strong>: ${detail}<br><span class="muted">Sauvé à ${new Date(
    savedAt
  ).toLocaleString()}</span>`;
}

function renderFlowState() {
  const currentStep = deriveCurrentStep();
  state.flow.currentStep = currentStep;

  const pendingStep = state.flow.pendingCalibration?.step || null;
  const stable = isStableLongEnough();

  elements.flowStepBadge.textContent = `Etape: ${labelForStep(currentStep)}`;
  elements.flowStepBadge.className = `chip ${
    currentStep === "guide"
      ? "success"
      : currentStep === "sensors"
        ? "warning"
        : "highlight"
  }`;
  elements.stabilityBadge.textContent = stable
    ? `Stabilité: OK`
    : `Stabilité: ${state.stability.sampleCount ? "instable" : "--"}`;
  elements.stabilityBadge.className = `chip ${stable ? "success" : "warning"}`;
  elements.flowHint.textContent = buildFlowHint(currentStep, pendingStep);

  updateCalibrationButtons(currentStep, pendingStep);
  renderProcessSteps(currentStep);
  syncDetailsPanels();
}

function updateCalibrationButtons(currentStep, pendingStep) {
  const buttonConfigs = [
    {
      step: "horizontal",
      element: elements.calibrateHorizontalBtn,
      label: "1. Téléphone à plat sur la table",
    },
    {
      step: "north",
      element: elements.calibrateNorthBtn,
      label: "2. Téléphone orienté vers le nord",
    },
    {
      step: "mount",
      element: elements.confirmMountBtn,
      label: "3. Téléphone fixé au tube, tube horizontal",
    },
    {
      step: "guide",
      element: elements.confirmFinderBtn,
      label: "4. Polaris dans le viseur",
    },
  ];

  buttonConfigs.forEach(({ step, element, label }) => {
    const isFinderButton = step === "guide";
    const isCurrent = currentStep === step;
    const isPending = pendingStep === (isFinderButton ? "finder" : step);
    const shouldShowFinderButton =
      isFinderButton &&
      currentStep === "guide" &&
      !state.calibration.finder.savedAt;
    element.classList.toggle(
      "hidden",
      isFinderButton ? !shouldShowFinderButton : !isCurrent
    );
    element.disabled = !state.filtered;
    element.textContent = isPending ? "Tenez immobile..." : label;
  });

  elements.resetCalibrationBtn.classList.toggle(
    "hidden",
    !hasAnyCalibration()
  );
}

function buildFlowHint(currentStep, pendingStep) {
  if (!state.filtered) {
    return "Activez les capteurs puis gardez le téléphone immobile pour calibrer.";
  }

  if (pendingStep) {
    const remaining = Math.max(0, STABILITY_HOLD_MS - state.stability.holdMs);
    return `${labelForStep(pendingStep)} en attente. Gardez le téléphone stable encore ${Math.ceil(
      remaining / 100
    ) / 10}s.`;
  }

  if (currentStep === "guide") {
    if (!state.calibration.finder.savedAt) {
      return "Le tube horizontal a été mémorisé. Cherchez maintenant Polaris en utilisant uniquement les deux vis EQ2. Quand Polaris entre dans le viseur, touchez OK.";
    }
    return state.flow.closeModeActive
      ? "Ne touchez plus au tube. Réglez seulement les vis d'altitude et d'azimut de l'EQ2."
      : "Polaris a été mémorisée dans le viseur. Arrêtez-vous ici pour l'instant, la suite pourra repartir de cette référence.";
  }

  return `Prochaine étape: ${labelForStep(
    currentStep
  )}. Touchez le bouton puis laissez l'app attendre automatiquement la stabilité.`;
}

function deriveCurrentStep() {
  if (!state.filtered) {
    return "sensors";
  }
  if (!state.calibration.horizontal.savedAt) {
    return "horizontal";
  }
  if (!state.calibration.north.savedAt) {
    return "north";
  }
  if (!state.calibration.mount.savedAt) {
    return "mount";
  }
  return "guide";
}

function labelForStep(step) {
  switch (step) {
    case "horizontal":
      return "table horizontale";
    case "north":
      return "nord sur table";
    case "mount":
      return "tube horizontal sur le télescope";
    case "finder":
      return "Polaris dans le viseur";
    case "guide":
      return state.calibration.finder.savedAt
        ? "Polaris mémorisée"
        : "viser Polaris";
    default:
      return "capteurs";
  }
}

function renderGuidance(orientation) {
  const location = getLocation();
  const polaris = computePolarisHorizontalCoordinates(
    location.latitude,
    location.longitude,
    new Date()
  );
  elements.targetAltitudeValue.textContent = formatDegrees(polaris.altitude);
  elements.targetAzimuthValue.textContent = formatDegrees(polaris.azimuth);
  elements.lstValue.textContent = formatHours(polaris.localSiderealHours);
  elements.locationValue.textContent = `${formatCoordinate(
    location.latitude
  )}, ${formatCoordinate(location.longitude)}`;
  elements.polarisMeta.textContent =
    `Polaris J2000: RA ${formatHours(POLARIS_RA_DEGREES / 15)}, Dec ${formatDegrees(
      POLARIS_DEC_DEGREES
    )}. Cible calculée pour votre heure et votre position.`;

  if (!orientation) {
    elements.currentAltitudeValue.textContent = "--";
    elements.currentAzimuthValue.textContent = "--";
    elements.altitudeDirection.textContent = "En attente";
    elements.altitudeDelta.textContent = "Δ --";
    elements.azimuthDirection.textContent = "En attente";
    elements.azimuthDelta.textContent = "Δ --";
    updateCompass(null, null);
    updateGuidanceAudio(null, null);
    updateCloseMode(null, null, null);
    renderEq2Hint(null, null, null);
    return;
  }

  const altitude = orientation.pitch;
  const azimuth = normalize360(orientation.yaw);
  const altitudeDelta = polaris.altitude - altitude;
  const azimuthDelta = shortestAngleDelta(polaris.azimuth, azimuth);

  elements.currentAltitudeValue.textContent = formatDegrees(altitude);
  elements.currentAzimuthValue.textContent = formatDegrees(azimuth);
  elements.altitudeDirection.textContent = describeAltitudeDirection(
    altitudeDelta
  );
  elements.altitudeDelta.textContent = `Δ ${formatDegrees(Math.abs(altitudeDelta))}`;
  elements.azimuthDirection.textContent = describeAzimuthDirection(azimuthDelta);
  elements.azimuthDelta.textContent = `Δ ${formatDegrees(Math.abs(azimuthDelta))}`;

  updateCompass(altitudeDelta, azimuthDelta);
  updateGuidanceAudio(altitudeDelta, azimuthDelta);
  const totalError = Math.hypot(altitudeDelta, azimuthDelta);
  updateCloseMode(totalError, altitudeDelta, azimuthDelta);
  renderEq2Hint(totalError, altitudeDelta, azimuthDelta);
}

function updateCloseMode(totalError, altitudeDelta, azimuthDelta) {
  if (state.calibration.finder.savedAt) {
    state.flow.closeModeActive = false;
    document.body.classList.remove("close-mode");
    elements.closeModeBanner.classList.add("hidden");
    renderFlowState();
    return;
  }

  if (state.flow.currentStep !== "guide" || totalError === null) {
    state.flow.closeModeActive = false;
  } else if (state.flow.closeModeActive) {
    state.flow.closeModeActive = totalError <= CLOSE_MODE_EXIT_THRESHOLD;
  } else {
    state.flow.closeModeActive = totalError <= CLOSE_MODE_THRESHOLD;
  }

  document.body.classList.toggle("close-mode", state.flow.closeModeActive);
  elements.closeModeBanner.classList.toggle("hidden", !state.flow.closeModeActive);

  if (!state.flow.closeModeActive) {
    renderFlowState();
    return;
  }

  if (totalError <= LOCK_READY_THRESHOLD) {
    elements.closeModeText.textContent =
      "Vous etes presque dessus. Si Polaris est dans le viseur, touchez maintenant le bouton OK.";
  } else {
    elements.closeModeText.textContent = `Altitude ${describeCloseAdjustment(
      altitudeDelta
    )} · Azimut ${describeCloseAdjustment(azimuthDelta)}.`;
  }
  renderFlowState();
}

function updateCompass(altitudeDelta, azimuthDelta) {
  const corrected = getCorrectedOrientation();
  const headingAngle = corrected ? corrected.yaw : 0;
  const headingRadians = ((headingAngle - 90) * Math.PI) / 180;
  const headingLength = 76;
  const headingX = 120 + Math.cos(headingRadians) * headingLength;
  const headingY = 120 + Math.sin(headingRadians) * headingLength;

  elements.headingNeedle.setAttribute("x2", headingX.toFixed(1));
  elements.headingNeedle.setAttribute("y2", headingY.toFixed(1));

  if (altitudeDelta === null || azimuthDelta === null) {
    elements.guidanceArrow.setAttribute("x2", "120");
    elements.guidanceArrow.setAttribute("y2", "120");
    return;
  }

  // La flèche encode simplement "où aller" : X = azimut, Y = altitude.
  const maxVisualDelta = 45;
  const dx = clamp(azimuthDelta / maxVisualDelta, -1, 1) * 70;
  const dy = clamp(-altitudeDelta / maxVisualDelta, -1, 1) * 70;
  elements.guidanceArrow.setAttribute("x2", (120 + dx).toFixed(1));
  elements.guidanceArrow.setAttribute("y2", (120 + dy).toFixed(1));
}

function describeAltitudeDirection(delta) {
  if (Math.abs(delta) < 1) {
    return "Altitude OK";
  }

  return delta > 0 ? "Monter" : "Descendre";
}

function describeAzimuthDirection(delta) {
  if (Math.abs(delta) < 1) {
    return "Azimut OK";
  }

  return delta > 0 ? "Tourner droite" : "Tourner gauche";
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }

    const root = document.documentElement;
    if (root.requestFullscreen) {
      await root.requestFullscreen();
      return;
    }

    if (root.webkitRequestFullscreen) {
      root.webkitRequestFullscreen();
      return;
    }

    setPermissionStatus(
      "Le mode plein écran n’est pas disponible sur ce navigateur.",
      true
    );
  } catch (error) {
    setPermissionStatus(`Plein écran impossible: ${error.message}`, true);
  }
}

async function toggleAudioGuidance() {
  if (!state.audio.supported) {
    elements.audioStatus.textContent =
      "Audio Web non disponible sur ce navigateur.";
    return;
  }

  try {
    if (!state.audio.enabled) {
      await ensureAudioContext();
      state.audio.enabled = true;
      state.audio.preferred = true;
      state.audio.nextBeepAt = 0;
      persistUiSession();
      renderAudioStatus();
      renderGuidance(getCorrectedOrientation());
      return;
    }

    state.audio.enabled = false;
    state.audio.preferred = false;
    state.audio.nextBeepAt = 0;
    persistUiSession();
    renderAudioStatus();
  } catch (error) {
    elements.audioStatus.textContent = `Audio impossible: ${error.message}`;
  }
}

async function ensureAudioContext() {
  if (!state.audio.context) {
    const AudioContextCtor =
      window.AudioContext || window.webkitAudioContext;
    state.audio.context = new AudioContextCtor();
  }

  if (state.audio.context.state === "suspended") {
    await state.audio.context.resume();
  }
}

function updateGuidanceAudio(altitudeDelta, azimuthDelta) {
  if (!state.audio.enabled || !state.audio.context) {
    return;
  }

  if (altitudeDelta === null || azimuthDelta === null) {
    state.audio.lastErrorDegrees = null;
    renderAudioStatus();
    return;
  }

  const totalError = Math.hypot(altitudeDelta, azimuthDelta);
  state.audio.lastErrorDegrees = totalError;

  if (state.audio.context.state !== "running") {
    renderAudioStatus();
    return;
  }

  const now = performance.now();
  if (now < state.audio.nextBeepAt) {
    renderAudioStatus();
    return;
  }

  const clampedError = clamp(totalError, 0, 25);
  const closeness = 1 - clampedError / 25;
  const intervalMs = 1200 - closeness * 1080;
  const frequency = 320 + closeness * 700;
  const gain = 0.015 + closeness * 0.09;
  const durationSeconds = 0.04 + closeness * 0.1;

  playGuidanceBeep(frequency, gain, durationSeconds);
  state.audio.nextBeepAt = now + intervalMs;
  renderAudioStatus();
}

function playGuidanceBeep(frequency, gainValue, durationSeconds) {
  const context = state.audio.context;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const startAt = context.currentTime;
  const endAt = startAt + durationSeconds;

  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(gainValue, startAt + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startAt);
  oscillator.stop(endAt + 0.01);
}

async function toggleWakeLock() {
  if (!("wakeLock" in navigator)) {
    elements.wakeLockStatus.textContent =
      "Wake Lock non disponible. Augmentez la luminosité et évitez l’extinction auto.";
    return;
  }

  try {
    if (state.wakeLockSentinel) {
      await state.wakeLockSentinel.release();
      state.wakeLockSentinel = null;
      state.wakeLockRequested = false;
      persistUiSession();
      renderWakeLockStatus();
      return;
    }

    state.wakeLockSentinel = await navigator.wakeLock.request("screen");
    state.wakeLockRequested = true;
    persistUiSession();
    state.wakeLockSentinel.addEventListener("release", () => {
      state.wakeLockSentinel = null;
      persistUiSession();
      renderWakeLockStatus();
    });
    renderWakeLockStatus();
  } catch (error) {
    elements.wakeLockStatus.textContent = `Wake Lock impossible: ${error.message}`;
  }
}

async function handleVisibilityChange() {
  if (document.visibilityState === "hidden") {
    state.audio.nextBeepAt = performance.now() + 1500;
  }

  if (
    document.visibilityState === "visible" &&
    state.wakeLockRequested &&
    !state.wakeLockSentinel &&
    "wakeLock" in navigator
  ) {
    try {
      state.wakeLockSentinel = await navigator.wakeLock.request("screen");
      renderWakeLockStatus();
    } catch (error) {
      elements.wakeLockStatus.textContent = `Wake Lock non réactivé: ${error.message}`;
    }
  }

  if (
    document.visibilityState === "visible" &&
    state.audio.enabled &&
    state.audio.context &&
    state.audio.context.state === "suspended"
  ) {
    try {
      await state.audio.context.resume();
      renderAudioStatus();
    } catch (error) {
      elements.audioStatus.textContent = `Audio non réactivé: ${error.message}`;
    }
  }
}

function handleDetailsToggle() {
  state.ui.calibrationDetailsOpen = elements.calibrationDetails.open;
  state.ui.rawDataDetailsOpen = elements.rawDataDetails.open;
  persistUiSession();
}

function syncDetailsPanels() {
  const mustShowCalibration =
    deriveCurrentStep() !== "guide" || !state.calibration.finder.savedAt;
  elements.calibrationDetails.open = mustShowCalibration
    ? true
    : state.ui.calibrationDetailsOpen;
  elements.rawDataDetails.open = state.ui.rawDataDetailsOpen;
}

function updateStabilityState(filtered) {
  const history = state.stability.history;
  history.push({
    pitch: filtered.pitch,
    roll: filtered.roll,
    yaw: filtered.yaw,
    at: Date.now(),
  });
  while (history.length > STABILITY_WINDOW) {
    history.shift();
  }

  if (history.length < 4) {
    state.stability.sampleCount = history.length;
    state.stability.pitchSpread = null;
    state.stability.rollSpread = null;
    state.stability.yawSpread = null;
    state.stability.isStable = false;
    state.stability.stableSince = null;
    state.stability.holdMs = 0;
    return;
  }

  const pitchValues = history.map((sample) => sample.pitch);
  const rollValues = history.map((sample) => sample.roll);
  const yawValues = history.map((sample) => sample.yaw);
  const pitchSpread = Math.max(...pitchValues) - Math.min(...pitchValues);
  const rollSpread = Math.max(...rollValues) - Math.min(...rollValues);
  const yawSpread = computeCircularSpread(yawValues);
  const isStable =
    pitchSpread <= STABILITY_PITCH_ROLL_THRESHOLD &&
    rollSpread <= STABILITY_PITCH_ROLL_THRESHOLD &&
    yawSpread <= STABILITY_YAW_THRESHOLD;

  if (isStable && !state.stability.stableSince) {
    state.stability.stableSince = Date.now();
  } else if (!isStable) {
    state.stability.stableSince = null;
  }

  state.stability.sampleCount = history.length;
  state.stability.pitchSpread = pitchSpread;
  state.stability.rollSpread = rollSpread;
  state.stability.yawSpread = yawSpread;
  state.stability.isStable = isStable;
  state.stability.holdMs = state.stability.stableSince
    ? Date.now() - state.stability.stableSince
    : 0;
}

function isStableLongEnough() {
  return state.stability.isStable && state.stability.holdMs >= STABILITY_HOLD_MS;
}

function updateOrientationWarning() {
  const isLandscape = window.innerWidth > window.innerHeight;
  elements.orientationWarning.classList.toggle("hidden", !isLandscape);
}

function renderPlatformState() {
  elements.platformBadge.textContent = state.platform.label;
  elements.secureContextBadge.textContent = window.isSecureContext
    ? "Contexte sécurisé"
    : "HTTP local / non sécurisé";
  elements.permissionHint.textContent = buildPermissionHint();
}

function renderLocationStatus() {
  if (state.location.error) {
    elements.locationStatus.textContent = state.location.error;
    return;
  }

  if (state.location.source === "gps" && state.location.timestamp) {
    elements.locationStatus.textContent =
      `Position GPS active. Mise à jour ${new Date(
        state.location.timestamp
      ).toLocaleTimeString()}.`;
    return;
  }

  elements.locationStatus.textContent =
    "Position manuelle active. Utilisez “Ma position” pour l’automatiser.";
}

function renderAudioStatus() {
  if (!state.audio.supported) {
    elements.audioGuidanceBtn.classList.remove("active");
    elements.audioGuidanceBtn.textContent = "Son indispo";
    elements.audioStatus.textContent =
      "Audio Web non disponible sur ce navigateur.";
    return;
  }

  if (!state.audio.enabled) {
    elements.audioGuidanceBtn.classList.remove("active");
    elements.audioGuidanceBtn.textContent = "Son guidance";
    elements.audioStatus.textContent =
      state.audio.preferred
        ? "Le son etait actif la derniere fois. Touchez pour le re-activer."
        : "Son guidance inactif. Activez-le avec le bouton.";
    return;
  }

  elements.audioGuidanceBtn.classList.add("active");
  elements.audioGuidanceBtn.textContent = "Couper son";

  if (state.audio.lastErrorDegrees === null) {
    elements.audioStatus.textContent =
      "Son guidance actif. En attente d'une cible exploitable.";
    return;
  }

  elements.audioStatus.textContent =
    `Son guidance actif. Erreur ${state.audio.lastErrorDegrees.toFixed(
      2
    )}°. Plus vous etes proche, plus les bips accelerent.`;
}

function renderWakeLockStatus() {
  if (!("wakeLock" in navigator)) {
    elements.wakeLockStatus.textContent =
      "Wake Lock indisponible sur ce navigateur.";
    return;
  }

  if (state.wakeLockSentinel) {
    elements.wakeLockStatus.textContent = "Wake Lock actif.";
    return;
  }

  if (state.wakeLockRequested) {
    elements.wakeLockStatus.textContent =
      "Wake Lock mémorisé. Touchez le bouton pour le relancer si besoin.";
    return;
  }

  elements.wakeLockStatus.textContent =
    "Wake Lock indisponible ou non demandé.";
}

function renderEq2Hint(totalError, altitudeDelta, azimuthDelta) {
  if (state.flow.currentStep !== "guide") {
    elements.eq2Hint.textContent =
      "Process réel : table horizontale, nord sur table, téléphone scotché au tube avec tube horizontal pour apprendre le biais, puis seulement les deux vis EQ2.";
    return;
  }

  if (totalError === null) {
    elements.eq2Hint.textContent =
      "Après l'étape 3, le biais mécanique du montage est appris. Utilisez ensuite seulement les deux vis EQ2.";
    return;
  }

  if (state.calibration.finder.savedAt) {
    elements.eq2Hint.textContent =
      "Polaris est mémorisée dans le viseur. La prochaine phase pourra repartir de cette position.";
    return;
  }

  if (totalError <= LOCK_READY_THRESHOLD) {
    elements.eq2Hint.textContent =
      "Polaris doit être très proche. Continuez seulement avec les deux vis EQ2 puis touchez OK quand elle entre dans le viseur.";
    return;
  }

  elements.eq2Hint.textContent =
    `Réglez uniquement les vis EQ2. Altitude ${describeEq2Axis(
      altitudeDelta,
      "monter",
      "descendre"
    )}, azimut ${describeEq2Axis(azimuthDelta, "droite", "gauche")}.`;
}

function buildPermissionHint() {
  if (!state.sensorSupported) {
    return "Ce navigateur ne fournit pas DeviceOrientation.";
  }

  if (state.platform.ios) {
    return "iOS: ouvrez la page en HTTPS, puis touchez le bouton pour la permission Safari.";
  }

  if (state.platform.android) {
    return "Android: preferez HTTPS local pour garantir un contexte securise et stable.";
  }

  return "Ouvrez la page en HTTPS puis touchez le bouton pour lancer l'ecoute des capteurs.";
}

function detectPlatform() {
  const ua = navigator.userAgent || "";
  const ios =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);

  if (ios) {
    return { ios: true, android: false, label: "iOS / iPadOS" };
  }

  if (android) {
    return { ios: false, android: true, label: "Android" };
  }

  return { ios: false, android: false, label: "Autre navigateur" };
}

function loadCalibration() {
  try {
    const saved = localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!saved) {
      return defaultCalibration();
    }

    const defaults = defaultCalibration();
    const parsed = JSON.parse(saved);
    return {
      horizontal: { ...defaults.horizontal, ...(parsed.horizontal || {}) },
      north: { ...defaults.north, ...(parsed.north || {}) },
      mount: { ...defaults.mount, ...(parsed.mount || {}) },
      finder: { ...defaults.finder, ...(parsed.finder || {}) },
    };
  } catch (error) {
    return defaultCalibration();
  }
}

function saveCalibration() {
  localStorage.setItem(
    CALIBRATION_STORAGE_KEY,
    JSON.stringify(state.calibration)
  );
}

function loadUiSession() {
  const defaults = defaultUiSession();

  try {
    const saved = localStorage.getItem(UI_SESSION_STORAGE_KEY);
    if (!saved) {
      return defaults;
    }

    const parsed = JSON.parse(saved);
    return {
      ...defaults,
      audioEnabled: Boolean(parsed.audioEnabled),
      wakeLockPreferred: Boolean(parsed.wakeLockPreferred),
      calibrationDetailsOpen:
        parsed.calibrationDetailsOpen ?? defaults.calibrationDetailsOpen,
      rawDataDetailsOpen:
        parsed.rawDataDetailsOpen ?? defaults.rawDataDetailsOpen,
      location: {
        ...defaults.location,
        ...(parsed.location || {}),
      },
    };
  } catch (error) {
    return defaults;
  }
}

function persistUiSession() {
  state.ui = {
    audioEnabled: state.audio.preferred,
    wakeLockPreferred: state.wakeLockRequested,
    calibrationDetailsOpen: elements.calibrationDetails?.open ?? true,
    rawDataDetailsOpen: elements.rawDataDetails?.open ?? false,
    location: {
      latitude: state.location.latitude,
      longitude: state.location.longitude,
      source: state.location.source,
      timestamp: state.location.timestamp,
    },
  };

  localStorage.setItem(UI_SESSION_STORAGE_KEY, JSON.stringify(state.ui));
}

function syncLocationInputs() {
  elements.latitudeInput.value = state.location.latitude.toFixed(4);
  elements.longitudeInput.value = state.location.longitude.toFixed(4);
}

function defaultCalibration() {
  return {
    horizontal: { pitch: 0, roll: 0, savedAt: null },
    north: { yaw: 0, savedAt: null },
    mount: { pitch: 0, roll: 0, savedAt: null },
    finder: { pitch: 0, roll: 0, yaw: 0, savedAt: null },
  };
}

function hasAnyCalibration() {
  return Boolean(
    state.calibration.horizontal.savedAt ||
      state.calibration.north.savedAt ||
      state.calibration.mount.savedAt ||
      state.calibration.finder.savedAt
  );
}

function renderProcessSteps(currentStep) {
  updateProcessStep(
    elements.processHorizontal,
    elements.processHorizontalState,
    state.calibration.horizontal.savedAt,
    currentStep === "horizontal"
  );
  updateProcessStep(
    elements.processNorth,
    elements.processNorthState,
    state.calibration.north.savedAt,
    currentStep === "north"
  );
  updateProcessStep(
    elements.processMount,
    elements.processMountState,
    state.calibration.mount.savedAt,
    currentStep === "mount"
  );
  updateProcessStep(
    elements.processFinder,
    elements.processFinderState,
    state.calibration.finder.savedAt,
    currentStep === "guide"
  );
}

function updateProcessStep(card, label, savedAt, isCurrent) {
  card.classList.remove("is-current", "is-done");
  if (savedAt) {
    card.classList.add("is-done");
    label.textContent = "OK";
    return;
  }
  if (isCurrent) {
    card.classList.add("is-current");
    label.textContent = "En cours";
    return;
  }
  label.textContent = "À faire";
}

function defaultUiSession() {
  return {
    audioEnabled: false,
    wakeLockPreferred: false,
    calibrationDetailsOpen: true,
    rawDataDetailsOpen: false,
    location: {
      latitude: 48.7,
      longitude: 2.3,
      source: "manual",
      timestamp: null,
    },
  };
}

function defaultStabilityState() {
  return {
    history: [],
    sampleCount: 0,
    pitchSpread: null,
    rollSpread: null,
    yawSpread: null,
    isStable: false,
    stableSince: null,
    holdMs: 0,
  };
}

function setPermissionStatus(message, isError) {
  elements.permissionStatus.textContent = message;
  elements.permissionStatus.style.color = isError
    ? "var(--warning)"
    : "var(--muted)";
}

function parseLatitude() {
  const value = Number.parseFloat(elements.latitudeInput.value);
  if (Number.isNaN(value)) {
    return 48.7;
  }

  return clamp(value, -90, 90);
}

function parseLongitude() {
  const value = Number.parseFloat(elements.longitudeInput.value);
  if (Number.isNaN(value)) {
    return 2.3;
  }

  return clamp(value, -180, 180);
}

function getLocation() {
  return {
    latitude: parseLatitude(),
    longitude: parseLongitude(),
  };
}

function computePolarisHorizontalCoordinates(latitude, longitude, date) {
  // Conversion équatoriale -> horizontale pour fournir une cible alt/az locale.
  const lstDegrees = computeLocalSiderealDegrees(longitude, date);
  const hourAngleDegrees = normalize180(lstDegrees - POLARIS_RA_DEGREES);

  const latitudeRad = toRadians(latitude);
  const declinationRad = toRadians(POLARIS_DEC_DEGREES);
  const hourAngleRad = toRadians(hourAngleDegrees);

  const sinAltitude =
    Math.sin(declinationRad) * Math.sin(latitudeRad) +
    Math.cos(declinationRad) * Math.cos(latitudeRad) * Math.cos(hourAngleRad);
  const altitude = toDegrees(Math.asin(clamp(sinAltitude, -1, 1)));

  const azimuth =
    normalize360(
      toDegrees(
        Math.atan2(
          Math.sin(hourAngleRad),
          Math.cos(hourAngleRad) * Math.sin(latitudeRad) -
            Math.tan(declinationRad) * Math.cos(latitudeRad)
        )
      ) + 180
    );

  return {
    altitude,
    azimuth,
    localSiderealHours: lstDegrees / 15,
  };
}

function computeLocalSiderealDegrees(longitude, date) {
  const julianDate = computeJulianDate(date);
  const daysSinceJ2000 = julianDate - 2451545.0;
  const gmstHours =
    18.697374558 + 24.06570982441908 * daysSinceJ2000;
  return normalize360(gmstHours * 15 + longitude);
}

function computeJulianDate(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

function describeGeolocationError(error) {
  switch (error.code) {
    case 1:
      return "Accès position refusé. Les coordonnées manuelles restent utilisables.";
    case 2:
      return "Position indisponible. Vérifiez GPS/Wi-Fi puis réessayez.";
    case 3:
      return "Position trop lente à récupérer. Réessayez en extérieur si besoin.";
    default:
      return "Impossible de récupérer la position. Utilisez les coordonnées manuelles.";
  }
}

function computeCircularSpread(values) {
  if (!values.length) {
    return 0;
  }

  const center = averageSamples(values, true);
  return values.reduce(
    (maxSpread, value) =>
      Math.max(maxSpread, Math.abs(shortestAngleDelta(center, value))),
    0
  );
}

function describeCloseAdjustment(delta) {
  if (delta === null) {
    return "--";
  }
  if (Math.abs(delta) < 0.4) {
    return "presque parfait";
  }
  return `${delta > 0 ? "+" : "-"}${Math.abs(delta).toFixed(1)}°`;
}

function describeEq2Axis(delta, positiveLabel, negativeLabel) {
  if (delta === null || Math.abs(delta) < 0.4) {
    return "presque bon";
  }

  return `${delta > 0 ? positiveLabel : negativeLabel} de ${Math.abs(delta).toFixed(
    1
  )}°`;
}

function shortestAngleDelta(target, current) {
  return ((target - current + 540) % 360) - 180;
}

function normalize180(value) {
  return ((value + 180) % 360 + 360) % 360 - 180;
}

function normalize360(value) {
  return ((value % 360) + 360) % 360;
}

function clampSignedAngle(value) {
  return clamp(value, -180, 180);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toRadians(value) {
  return (value * Math.PI) / 180;
}

function toDegrees(value) {
  return (value * 180) / Math.PI;
}

function formatDegrees(value) {
  if (value === null || Number.isNaN(value)) {
    return "--";
  }

  return `${value.toFixed(1)}°`;
}

function formatHours(value) {
  if (value === null || Number.isNaN(value)) {
    return "--";
  }

  const normalized = ((value % 24) + 24) % 24;
  const hours = Math.floor(normalized);
  const minutes = Math.floor((normalized - hours) * 60);
  const seconds = Math.floor((((normalized - hours) * 60) - minutes) * 60);
  return `${String(hours).padStart(2, "0")}h${String(minutes).padStart(
    2,
    "0"
  )}m${String(seconds).padStart(2, "0")}s`;
}

function formatCoordinate(value) {
  if (value === null || Number.isNaN(value)) {
    return "--";
  }

  return `${value.toFixed(4)}°`;
}
