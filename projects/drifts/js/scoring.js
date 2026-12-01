// Driving Score: a transparent, research-based score for HOW someone drives
// (separate from UFAS, which scores alertness).
//
// Insurers don't publish their formulas, but what they measure and some thresholds are
// public, and naturalistic-driving research supplies the rest. Every number lives in
// SCORE_CONFIG with its source so it can be tuned (or calibrated per driver) later.
//
// Events are measured in ways that don't depend on how the phone is mounted:
//   • braking / acceleration from GPS speed change (mph per second), the same way
//     Progressive defines a hard brake;
//   • cornering as speed × turning rate, where turning rate is the phone's rotation
//     around the direction of gravity (true "yaw", whatever way the phone is facing).

const G_MPH_PER_S = 21.937;   // 1 g expressed in mph per second

const SCORE_CONFIG = {
  // Progressive Snapshot: "hard brakes are decreases in speed of about seven mph per second or greater"
  hardBrakeMphPerSec: 7.0,
  // SHRP2 naturalistic-driving studies: hard braking at a deceleration of 0.45 g (~9.9 mph/s)
  severeBrakeMphPerSec: 0.45 * G_MPH_PER_S,
  // Simons-Morton et al. (2012), elevated g-force events: acceleration > 0.35 g (~7.7 mph/s)
  hardAccelMphPerSec: 0.35 * G_MPH_PER_S,
  // Lateral (cornering) g: research uses ~0.4–0.5 g for harsh turns; tunable
  harshCornerG: 0.4,
  harshCornerMinSec: 0.4,      // must last this long (filters bumps / picking the phone up)
  cornerMinSpeedMph: 10,       // ignore parking-lot manoeuvres
  brakeMinSpeedMph: 10,        // a brake must start from at least this speed
  // Speed-change window: GPS gives ~1 fix per second; compare with the fix ~1.5 s earlier
  windowMinSec: 0.8,
  windowTargetSec: 1.5,
  windowMaxSec: 3.0,
  eventCooldownSec: 4,         // turns: one event per manoeuvre
  // Progressive counts late-night driving as riskier (roughly midnight–4 am)
  nightStartHour: 0,
  nightEndHour: 4,
  // Points lost per event, scaled per 100 miles (short trips are scaled as if 25 mi
  // so one event on a 2-mile drive doesn't wipe out the score).
  // NOTE: no insurer publishes weights. These are DRIFTS's own starting values, chosen so
  // 1 hard brake + 1 fast start in 30 mi ≈ 88 and a clean trip = 100. Tune with real data.
  weights: { hardBrake: 2, severeBrake: 5, hardAccel: 1.5, harshCorner: 1.5 },
  scaleMinMiles: 25,
  nightPenaltyMax: 10,         // points lost if 100% of the miles were at night
  // Each event also nudges the alertness pipeline; 50+ wakes the camera. A very hard brake
  // is above 50 on its own (panic stops can follow a lapse in attention); others need two.
  anomalyImpulse: { hardBrake: 30, severeBrake: 60, hardAccel: 20, harshCorner: 30 }
};

const DRIVE_EVENT_LABELS = {
  hardBrake: 'Hard brake',
  severeBrake: 'Very hard brake',
  hardAccel: 'Rapid acceleration',
  harshCorner: 'Harsh turn'
};

const scoringState = {
  speeds: [],                  // recent [{ t (ms), mph }]
  lastEvent: {},               // type -> time (ms)
  gravity: null,               // low-pass gravity vector in phone axes
  cornerSince: null,           // when lateral g first went over the limit
  cornerPeak: 0,
  brake: null,                 // ongoing hard brake: { fromMph, peak, start }
  accel: null                  // ongoing hard acceleration: { fromMph, peak, start }
};

function newDrivingStats() {
  return { hardBrake: 0, severeBrake: 0, hardAccel: 0, harshCorner: 0, nightMiles: 0 };
}

// ---------- Braking & acceleration (called with every GPS speed reading) ----------
function scoringOnSpeed(mph, tMs) {
  const buf = scoringState.speeds;
  buf.push({ t: tMs, mph });
  while (buf.length && tMs - buf[0].t > SCORE_CONFIG.windowMaxSec * 1000) buf.shift();
  if (!appState.sessionActive) return;

  // Compare with the reading closest to ~1.5 s earlier (smooths GPS noise)
  let ref = null, best = Infinity;
  for (const s of buf) {
    const age = (tMs - s.t) / 1000;
    if (age < SCORE_CONFIG.windowMinSec) continue;
    const diff = Math.abs(age - SCORE_CONFIG.windowTargetSec);
    if (diff < best) { best = diff; ref = s; }
  }
  if (!ref) return;
  const rate = (mph - ref.mph) / ((tMs - ref.t) / 1000);   // mph per second (negative = slowing)

  // One event per manoeuvre, recorded when it ends, at its strongest moment
  const st = scoringState;
  if (rate <= -SCORE_CONFIG.hardBrakeMphPerSec && (st.brake || ref.mph >= SCORE_CONFIG.brakeMinSpeedMph)) {
    if (!st.brake) st.brake = { fromMph: ref.mph, peak: 0, start: ref.t };
    st.brake.peak = Math.max(st.brake.peak, -rate);
  } else if (st.brake) {
    const b = st.brake; st.brake = null;
    const secs = ((tMs - b.start) / 1000).toFixed(1);
    recordDrivingEvent(b.peak >= SCORE_CONFIG.severeBrakeMphPerSec ? 'severeBrake' : 'hardBrake',
      `${Math.round(b.fromMph)} → ${Math.round(mph)} mph in ${secs} s, peak ${b.peak.toFixed(1)} mph/s`, tMs);
  }

  if (rate >= SCORE_CONFIG.hardAccelMphPerSec) {
    if (!st.accel) st.accel = { fromMph: ref.mph, peak: 0, start: ref.t };
    st.accel.peak = Math.max(st.accel.peak, rate);
  } else if (st.accel) {
    const a = st.accel; st.accel = null;
    const secs = ((tMs - a.start) / 1000).toFixed(1);
    recordDrivingEvent('hardAccel', `${Math.round(a.fromMph)} → ${Math.round(mph)} mph in ${secs} s, peak ${a.peak.toFixed(1)} mph/s`, tMs);
  }
}

// Clears half-finished manoeuvres when a trip ends or GPS resets
function scoringReset() {
  scoringState.speeds = [];
  scoringState.brake = null;
  scoringState.accel = null;
  scoringState.cornerSince = null;
}

// ---------- Cornering (called from devicemotion) ----------
function scoringOnMotion(event) {
  const a = event.accelerationIncludingGravity;
  const rot = event.rotationRate;
  if (!a || a.x == null || !rot) return;

  // Gravity direction in phone axes: the phone's own estimate if available, else a low-pass filter
  let gx, gy, gz;
  const lin = event.acceleration;
  if (lin && lin.x != null) {
    gx = a.x - lin.x; gy = a.y - lin.y; gz = a.z - lin.z;
  } else {
    const g = scoringState.gravity || { x: a.x, y: a.y, z: a.z };
    const k = 0.05;
    g.x += (a.x - g.x) * k; g.y += (a.y - g.y) * k; g.z += (a.z - g.z) * k;
    scoringState.gravity = g;
    gx = g.x; gy = g.y; gz = g.z;
  }
  const gLen = Math.hypot(gx, gy, gz);
  if (gLen < 5) return;   // phone in free fall / no clear gravity

  // rotationRate: beta = around x, gamma = around y, alpha = around z (deg/s)
  const yawDegPerSec = ((rot.beta || 0) * gx + (rot.gamma || 0) * gy + (rot.alpha || 0) * gz) / gLen;
  const fresh = appState.speedAt && Date.now() - appState.speedAt < 5000;
  const speedMph = fresh ? appState.speedMph : 0;
  const now = Date.now();

  if (!appState.sessionActive || speedMph < SCORE_CONFIG.cornerMinSpeedMph) {
    scoringState.cornerSince = null;
    return;
  }
  const lateralG = (speedMph / 2.23694) * Math.abs(yawDegPerSec * Math.PI / 180) / 9.80665;
  if (lateralG >= SCORE_CONFIG.harshCornerG) {
    if (!scoringState.cornerSince) { scoringState.cornerSince = now; scoringState.cornerPeak = 0; }
    scoringState.cornerPeak = Math.max(scoringState.cornerPeak, lateralG);
    if ((now - scoringState.cornerSince) / 1000 >= SCORE_CONFIG.harshCornerMinSec) {
      recordDrivingEvent('harshCorner', `${scoringState.cornerPeak.toFixed(2)} g sideways at ${Math.round(speedMph)} mph`, now);
      scoringState.cornerSince = null;
    }
  } else {
    scoringState.cornerSince = null;
  }
}

// ---------- Events ----------
function recordDrivingEvent(type, detail, tMs) {
  if (type === 'harshCorner') {
    if (tMs - (scoringState.lastEvent.harshCorner || 0) < SCORE_CONFIG.eventCooldownSec * 1000) return;
    scoringState.lastEvent.harshCorner = tMs;
  }

  if (currentTrip) {
    currentTrip.driving = currentTrip.driving || newDrivingStats();
    currentTrip.driving[type]++;
  }
  const label = DRIVE_EVENT_LABELS[type];
  tripEvent('drive', `${label}: ${detail}.`);
  logEvent(`[DRIVING] ${label}: ${detail}.`, type === 'severeBrake' ? 'danger' : 'warn');

  const impulse = SCORE_CONFIG.anomalyImpulse[type];
  appState.drivingAnomalyScore = Math.min(100, appState.drivingAnomalyScore + impulse);
  appState.lastAnomalyReason = label;
  appState.lastAnomalySource = 'S';
}

function scoringIsNight(date = new Date()) {
  const h = date.getHours();
  return h >= SCORE_CONFIG.nightStartHour && h < SCORE_CONFIG.nightEndHour;
}

// Called with every GPS distance increment during a trip
function scoringOnMiles(miles) {
  if (!currentTrip) return;
  currentTrip.driving = currentTrip.driving || newDrivingStats();
  if (scoringIsNight()) currentTrip.driving.nightMiles += miles;
}

// ---------- Score ----------
// Returns { score, penalties } for one trip, or null if it has no GPS distance
function tripDrivingScore(trip) {
  const miles = trip.miles || 0;
  if (miles < 0.5) return null;
  const d = trip.driving || newDrivingStats();
  const scale = 100 / Math.max(miles, SCORE_CONFIG.scaleMinMiles);
  const w = SCORE_CONFIG.weights;
  const events = (w.hardBrake * d.hardBrake + w.severeBrake * d.severeBrake +
                  w.hardAccel * d.hardAccel + w.harshCorner * d.harshCorner) * scale;
  const night = SCORE_CONFIG.nightPenaltyMax * Math.min(1, (d.nightMiles || 0) / miles);
  return { score: Math.max(0, Math.round(100 - events - night)), events: d };
}

// Miles-weighted average over the stored trips (last 7)
function overallDrivingScore() {
  let sum = 0, miles = 0;
  const totals = newDrivingStats();
  for (const t of tripLog) {
    const s = tripDrivingScore(t);
    if (!s) continue;
    sum += s.score * t.miles;
    miles += t.miles;
    for (const k of Object.keys(totals)) totals[k] += (s.events[k] || 0);
  }
  if (!miles) return null;
  return { score: Math.round(sum / miles), miles, totals };
}

function drivingScoreColor(v) {
  return v >= 85 ? '#34C759' : v >= 70 ? '#FF9500' : '#FF3B30';
}

function renderDrivingScore() {
  const el = document.getElementById('driving-score-card');
  if (!el) return;
  const o = overallDrivingScore();
  if (!o) {
    el.innerHTML = `<div class="ds-row"><div class="ds-ring ds-empty">--</div>
      <div><div class="ds-title">Driving Score</div>
      <div class="ds-sub">Drive with GPS on and your score appears here. It rates braking, acceleration, turns and late-night driving.</div></div></div>`;
    return;
  }
  const per100 = (n) => (n * 100 / o.miles).toFixed(1);
  const c = drivingScoreColor(o.score);
  el.innerHTML = `
    <div class="ds-row">
      <div class="ds-ring" style="border-color:${c};color:${c}">${o.score}</div>
      <div>
        <div class="ds-title">Driving Score</div>
        <div class="ds-sub">Last ${tripLog.filter(t => tripDrivingScore(t)).length} trips • ${o.miles.toFixed(1)} mi</div>
      </div>
    </div>
    <div class="telemetry-grid ds-grid">
      <div class="tele-box"><div class="tele-lbl">Hard Brakes</div><div class="tele-val mono">${o.totals.hardBrake + o.totals.severeBrake}</div><div class="tele-sub">${per100(o.totals.hardBrake + o.totals.severeBrake)}/100 mi</div></div>
      <div class="tele-box"><div class="tele-lbl">Fast Starts</div><div class="tele-val mono">${o.totals.hardAccel}</div><div class="tele-sub">${per100(o.totals.hardAccel)}/100 mi</div></div>
      <div class="tele-box"><div class="tele-lbl">Harsh Turns</div><div class="tele-val mono">${o.totals.harshCorner}</div><div class="tele-sub">${per100(o.totals.harshCorner)}/100 mi</div></div>
    </div>
    <div class="ds-note">Based on public insurer and research thresholds: hard brake ≥ 7 mph/s, rapid start ≥ 0.35 g, harsh turn ≥ 0.4 g. Late-night miles (12–4 am) count against the score.</div>`;
}
