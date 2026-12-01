// Stage 2: MediaPipe FaceMesh camera verification.

// ============================================================================
// STAGE 2: CONDITIONAL MEDIAPIPE FACEMESH ACTIVATION & VERIFICATION
// ============================================================================
const videoEl = document.getElementById('webcam-video');
const canvasEl = document.getElementById('vision-canvas');
const ctx = canvasEl.getContext('2d');

// MediaPipe Tasks "Face Landmarker", loaded from vendor/mediapipe (works offline).
// It finds 478 face points, eye-blink scores (blendshapes) and a 3D head-pose matrix.
const FACE_MODEL = {
  wasmPath: 'vendor/mediapipe/wasm',
  modelPath: 'vendor/mediapipe/face_landmarker.task',
  blinkClosed: 0.5,        // eyeBlink blendshape (0 open … 1 closed) above this = closed
  earClosed: 0.21          // fallback if blendshapes are missing: eye aspect ratio below this = closed
};
let faceLandmarker = null;
let faceDrawer = null;
let lastVideoTime = -1;

async function initMediaPipe() {
  setFaceModelStatus('loading');
  try {
    if (!window.Vision) throw new Error('MediaPipe library (vendor/mediapipe/vision_bundle.js) did not load');
    const { FilesetResolver, FaceLandmarker, DrawingUtils } = window.Vision;
    const fileset = await FilesetResolver.forVisionTasks(FACE_MODEL.wasmPath);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: FACE_MODEL.modelPath, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
    try {
      faceLandmarker = await FaceLandmarker.createFromOptions(fileset, options('GPU'));
    } catch (gpuErr) {
      console.warn('DRIFTS: GPU face model unavailable, using CPU', gpuErr);
      faceLandmarker = await FaceLandmarker.createFromOptions(fileset, options('CPU'));
    }
    faceDrawer = new DrawingUtils(ctx);
    setFaceModelStatus('ready');
  } catch (e) {
    console.warn('MediaPipe initialization error:', e);
    setFaceModelStatus('failed');
  }
}

// Shows whether the face model is loaded and stored for offline use (Sensors tab)
async function setFaceModelStatus(state) {
  const el = document.getElementById('dev-model-status');
  if (!el) return;
  if (state === 'loading') { el.textContent = 'Face model: loading…'; el.style.color = '#8E8E93'; return; }
  if (state === 'failed') { el.textContent = 'Face model failed to load'; el.style.color = '#FF3B30'; return; }
  let offline = false;
  try {
    offline = !!(await caches.match(FACE_MODEL.modelPath)) && !!(await caches.match(FACE_MODEL.wasmPath + '/vision_wasm_internal.wasm'));
  } catch (e) {}
  el.textContent = offline ? 'Face model ready • works offline ✓' : 'Face model ready • saving for offline…';
  el.style.color = offline ? '#34C759' : '#FF9500';
  if (!offline && 'serviceWorker' in navigator) setTimeout(() => setFaceModelStatus('ready'), 5000);
}

function activateStage2Vision(reasonText, sourceCode = 'M', opts = {}) {
  const wasActive = appState.visionActive;
  appState.visionActive = true;
  appState.lastFaceCheckAt = Date.now();   // any camera check resets the routine timer (js/facecheck.js)
  if (!wasActive) bleCameraSignal(true, sourceCode, reasonText);
  // Every real camera alert during a driving session lowers the UFAS ceiling
  if (!wasActive) { appState.cameraWokeAt = performance.now(); appState.eyesClosedSince = null; appState.eyesClosedFor = 0; }
  if (!wasActive && appState.sessionActive && !opts.test) applyCameraAlertPenalty(sourceCode, reasonText);
  appState.clearFaceSeconds = 0;
  appState.pitchBaseline = null;
  appState.yawBaseline = null;

  document.getElementById('vision-standby-overlay').classList.add('hidden');
  const vCard = document.getElementById('vision-card');
  vCard.classList.add('triggered');
  vCard.classList.remove('collapsed'); // Automatically open dropdown when checking driver
  const barFill = document.getElementById('cam-timer-bar-fill');
  if (barFill) barFill.style.width = '100%';
  const inlineTxt = document.getElementById('cam-timer-inline-txt');
  if (inlineTxt) inlineTxt.textContent = `${appState.cameraCheckDuration.toFixed(1)}s`;
  const pill = document.getElementById('vision-state-pill');
  pill.textContent = `VERIFYING (${appState.cameraCheckDuration}s)`;
  pill.classList.add('active');
  document.getElementById('island-cam-dot').classList.add('cam-active');
  document.getElementById('cam-timer-lbl').textContent = `Checking Driver • ${appState.cameraCheckDuration}s left`;

  showToast(reasonText);

  if (!appState.webcamRunning) {
    startRealWebcam();
  }
}

function dismissStage2ToStandby() {
  if (appState.visionActive) bleCameraSignal(false);
  appState.visionActive = false;
  appState.drivingAnomalyScore = 0;
  stopRealWebcam();
  document.getElementById('vision-standby-overlay').classList.remove('hidden');
  const vCard = document.getElementById('vision-card');
  vCard.classList.remove('triggered');
  vCard.classList.add('collapsed'); // Automatically collapse and hide the camera UI
  const barFill = document.getElementById('cam-timer-bar-fill');
  if (barFill) barFill.style.width = '0%';
  const pill = document.getElementById('vision-state-pill');
  pill.textContent = 'SLEEPING';
  pill.classList.remove('active');
  document.getElementById('island-cam-dot').classList.remove('cam-active');
  document.getElementById('cam-timer-lbl').textContent = 'Standby (Saves Battery)';
  if (appState.sessionActive) {
    const secs = appState.cameraWokeAt ? ((performance.now() - appState.cameraWokeAt) / 1000).toFixed(0) : '?';
    tripEvent('clear', `Camera back to standby after ${secs} s. UFAS held at ${Math.round(appState.ufasCeiling)}, recovering ~${UFAS_CONFIG.recoveryPointsPerMin} pts/min.`);
  }
  logEvent(appState.sessionActive
    ? `Driver verified alert. Camera back to standby. UFAS held at ${Math.round(appState.ufasCeiling)} and recovering slowly.`
    : 'Driver verified alert. Stage 2 FaceMesh returned to low-power standby.');
}

async function startRealWebcam() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user' }
    });
    videoEl.srcObject = stream;
    await videoEl.play();

    // Adapt canvas dimensions directly to the native camera stream dimensions
    if (videoEl.videoWidth && videoEl.videoHeight) {
      canvasEl.width = videoEl.videoWidth;
      canvasEl.height = videoEl.videoHeight;
    }

    appState.webcamRunning = true;
    document.getElementById('dev-cam-status').textContent = 'Live Webcam Active';
    pumpWebcamToFaceMesh();
  } catch (err) {
    showToast('Camera permission is required for live face verification.');
  }
}

function stopRealWebcam() {
  if (videoEl.srcObject) {
    videoEl.srcObject.getTracks().forEach(t => t.stop());
    videoEl.srcObject = null;
  }
  appState.webcamRunning = false;
  appState.faceDetected = false;
}

function pumpWebcamToFaceMesh() {
  if (!appState.webcamRunning) return;
  // Only analyze new video frames (the camera is usually slower than the screen)
  if (appState.visionActive && videoEl.readyState >= 2 && faceLandmarker && videoEl.currentTime !== lastVideoTime) {
    lastVideoTime = videoEl.currentTime;
    try {
      onFaceResults(faceLandmarker.detectForVideo(videoEl, performance.now()));
    } catch (e) {
      console.warn('DRIFTS: face detection error', e);
    }
  }
  requestAnimationFrame(pumpWebcamToFaceMesh);
}

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function calcEAR(lm, idx) {
  const v1 = dist2D(lm[idx[1]], lm[idx[5]]);
  const v2 = dist2D(lm[idx[2]], lm[idx[4]]);
  const h = dist2D(lm[idx[0]], lm[idx[3]]) || 0.1;
  return (v1 + v2) / (2.0 * h);
}

// Head rotation in degrees from the 4x4 facial transformation matrix (column-major).
// Yaw = turning left/right, pitch = nodding up/down.
function headPoseFromMatrix(m) {
  const d = m.data;
  const r = (row, col) => d[col * 4 + row];
  const pitch = Math.asin(Math.max(-1, Math.min(1, -r(1, 2)))) * 180 / Math.PI;
  const yaw = Math.atan2(r(0, 2), r(2, 2)) * 180 / Math.PI;
  return { yaw, pitch };
}

function blendshapeScore(result, name) {
  const cats = result.faceBlendshapes && result.faceBlendshapes[0] && result.faceBlendshapes[0].categories;
  if (!cats) return null;
  const c = cats.find(x => x.categoryName === name);
  return c ? c.score : null;
}

function onFaceResults(result) {
  // Dynamically match canvas resolution to incoming camera frame dimensions
  if (videoEl.videoWidth && videoEl.videoHeight) {
    if (canvasEl.width !== videoEl.videoWidth || canvasEl.height !== videoEl.videoHeight) {
      canvasEl.width = videoEl.videoWidth;
      canvasEl.height = videoEl.videoHeight;
    }
  }

  const w = canvasEl.width;
  const h = canvasEl.height;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, 0, 0, w, h);

  if (result.faceLandmarks && result.faceLandmarks.length > 0) {
    appState.faceDetected = true;
    const lm = result.faceLandmarks[0];
    const leftE = calcEAR(lm, [33, 160, 158, 133, 153, 144]);
    const rightE = calcEAR(lm, [362, 385, 387, 263, 373, 380]);
    appState.ear = (leftE + rightE) / 2;

    // Eyes: the model's blink scores are more reliable than the eye-shape ratio
    const blinkL = blendshapeScore(result, 'eyeBlinkLeft');
    const blinkR = blendshapeScore(result, 'eyeBlinkRight');
    appState.eyeBlink = blinkL != null && blinkR != null ? (blinkL + blinkR) / 2 : null;
    appState.eyeClosed = appState.eyeBlink != null ? appState.eyeBlink >= FACE_MODEL.blinkClosed : appState.ear < FACE_MODEL.earClosed;

    // Head pose: real angles from the 3D matrix, or the old nose-position estimate as a fallback
    let rawYaw, rawPitchRatio;
    const matrix = result.facialTransformationMatrixes && result.facialTransformationMatrixes[0];
    if (matrix) {
      const pose = headPoseFromMatrix(matrix);
      rawYaw = pose.yaw;
      rawPitchRatio = -pose.pitch / 75;   // same units as the fallback, so the baseline code below is unchanged
    } else {
      const nose = lm[1], lEye = lm[33], rEye = lm[263];
      const eyeDist = dist2D(lEye, rEye) || 0.1;
      rawYaw = ((nose.x - (lEye.x + rEye.x) / 2) / eyeDist) * -75;
      rawPitchRatio = (nose.y - (lEye.y + rEye.y) / 2) / eyeDist;
    }

    // Auto-calibrate neutral forward gaze so the driver doesn't have to look down
    if (appState.pitchBaseline === null) {
      appState.pitchBaseline = rawPitchRatio;
      appState.yawBaseline = rawYaw;
    } else if (Math.abs(appState.yaw) < 15 && Math.abs(appState.pitch) < 15) {
      // Gently adapt baseline to natural upright posture
      appState.pitchBaseline = appState.pitchBaseline * 0.995 + rawPitchRatio * 0.005;
      appState.yawBaseline = appState.yawBaseline * 0.995 + rawYaw * 0.005;
    }

    appState.yaw = rawYaw - appState.yawBaseline;
    appState.pitch = (appState.pitchBaseline - rawPitchRatio) * 75;

    if (faceDrawer) {
      const FL = window.Vision.FaceLandmarker;
      faceDrawer.drawConnectors(lm, FL.FACE_LANDMARKS_TESSELATION, { color: '#0A84FF35', lineWidth: 0.6 });
      faceDrawer.drawConnectors(lm, FL.FACE_LANDMARKS_RIGHT_EYE, { color: '#30D158', lineWidth: 1.6 });
      faceDrawer.drawConnectors(lm, FL.FACE_LANDMARKS_LEFT_EYE, { color: '#30D158', lineWidth: 1.6 });
    }
  } else {
    appState.faceDetected = false;
  }
  ctx.restore();
}
