// Chronologie du hero (rendus HD du 18/11) : 187 poses de tour debout (P1 du 01/12 : 6 poses en plus en fin de tour),
// puis 150 poses du geste, images Blender 76 a 225 (ouverture, cuillere, bouchee, pose finale).
export const heroTurnFrames = 187;
export const heroFrameCount = 337;

// Zero-based positions in the rendered sequence. The gesture starts at g076.
const spoonEnters = heroTurnFrames + (135 - 76);
const biteClearsRim = heroTurnFrames + (194 - 76);
const savorRevealStart = biteClearsRim - 2;

export function heroGestureAtFrame(index) {
  if (index >= biteClearsRim) return 'savor';
  if (index >= spoonEnters) return 'plunge';
  if (index >= heroTurnFrames) return 'open';
  return undefined;
}
function revealBetween(index, start, end) {
  const value = Math.max(0, Math.min(1, (index - start) / (end - start)));
  return value * value * (3 - 2 * value);
}

// Whitening follows the drawn product pose independently of the text's position.
export function heroGestureReveal(index) {
  return {
    layersFade: revealBetween(index, 160, heroTurnFrames),
    open: revealBetween(index, heroTurnFrames, heroTurnFrames + 23),
    plunge: revealBetween(index, spoonEnters, spoonEnters + 18),
    savor: revealBetween(index, savorRevealStart, biteClearsRim + 12),
  };
}

// P1 (01/12) : angle de chaque pose du tour, en degres. Tous les 2 degres jusqu'a 350, puis des pas de plus en plus fins : la canette
// ralentit et s'arrete face au logo au lieu de s'arreter net. La derniere pose (360) reprend la premiere.
export const heroTurnAngles = [
  ...Array.from({length: 176}, (_, index) => 2 * index),
  351, 352, 353, 354, 355, 356, 357, 358, 358.5, 359.25, 360,
];
// Preserve the start of the rotation and give the saved scroll distance to the gestures.
const previousTurnEnd = .625;
const turnAccelerationStart = .44;
export const heroTurnEnd = .535;
export const heroGestureEnd = .98;
// Progression cumulee (0 -> 1) de chaque pose du geste, de la derniere pose du tour a la derniere du geste, sur
// [heroTurnEnd, heroGestureEnd]. Bloc genere par un outil de mesure non livre avec le site : ne pas le retoucher a la main.
// RYTHME-DEBUT
// 151 valeurs ; ecart visuel median 8.24, plancher 4.53, lissage 5 poses.
export const heroGestureSteps = [0.00000,0.00320,0.00641,0.00961,0.01282,0.01602,0.01923,0.02243,0.02564,0.02884,0.03205,0.03525,0.03846,0.04166,0.04487,0.04807,0.05128,0.05448,0.05769,0.06089,0.06410,0.06730,0.07051,0.07375,0.07717,0.08105,0.08512,0.08920,0.09331,0.09731,0.10085,0.10420,0.10755,0.11082,0.11402,0.11728,0.12058,0.12388,0.12719,0.13049,0.13375,0.13695,0.14016,0.14341,0.14717,0.15213,0.15871,0.16709,0.17685,0.18706,0.19608,0.20347,0.20906,0.21323,0.21643,0.21964,0.22284,0.22643,0.23025,0.23502,0.24097,0.24850,0.25700,0.26690,0.27757,0.28878,0.29992,0.31150,0.32295,0.33412,0.34459,0.35449,0.36340,0.37162,0.37920,0.38731,0.39489,0.40288,0.41057,0.41801,0.42390,0.42974,0.43627,0.44296,0.45052,0.45961,0.46970,0.47921,0.48905,0.49848,0.50731,0.51599,0.52474,0.53304,0.54185,0.55049,0.55888,0.56651,0.57447,0.58211,0.58897,0.59519,0.60161,0.60724,0.61246,0.61798,0.62398,0.62977,0.63611,0.64227,0.64914,0.65568,0.66203,0.66891,0.67633,0.68444,0.69360,0.70402,0.71523,0.72756,0.74018,0.75312,0.76610,0.77891,0.79154,0.80391,0.81749,0.83207,0.84724,0.86179,0.87630,0.88899,0.90007,0.90892,0.91717,0.92471,0.93183,0.93804,0.94512,0.95202,0.95859,0.96456,0.97030,0.97523,0.97950,0.98312,0.98662,0.99013,0.99342,0.99671,1.00000];
// RYTHME-FIN

// Debut du tour a vitesse constante (85 %), puis les 15 derniers pourcents ralentissent jusqu'a l'arret sur la face logo
// (courbe cubique : vitesse continue au raccord, nulle a la fin).
const turnSlowdown = .85;
export function heroTurnAngle(progress) {
  const u = Math.min(1, Math.max(0, progress));
  if (u <= turnSlowdown) return 360 * u;
  const t = (u - turnSlowdown) / (1 - turnSlowdown), start = 360 * turnSlowdown, rest = 360 - start;
  return start + rest * (t + t * t - t * t * t);
}
export function heroTurnIndex(progress) {
  const angle = heroTurnAngle(progress);
  let lo = 0, hi = heroTurnAngles.length - 1;
  while (hi - lo > 1) {
    const middle = (lo + hi) >> 1;
    if (heroTurnAngles[middle] <= angle) lo = middle; else hi = middle;
  }
  const span = heroTurnAngles[hi] - heroTurnAngles[lo];
  return lo + (span > 0 ? (angle - heroTurnAngles[lo]) / span : 0);
}

export function heroFrameProgress(progress) {
  const position = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const last = heroFrameCount - 1;
  if (position <= heroTurnEnd) {
    const tail = Math.max(0, (position - turnAccelerationStart) / (heroTurnEnd - turnAccelerationStart));
    const turnPosition = position + (previousTurnEnd - heroTurnEnd) * tail ** 2;
    return heroTurnIndex(turnPosition / previousTurnEnd) / last;
  }
  if (position >= heroGestureEnd) return 1;
  const gestureProgress = (position - heroTurnEnd) / (heroGestureEnd - heroTurnEnd);
  // Shift some of the extra scroll distance toward the lifted bite.
  const paced = gestureProgress + .36 * gestureProgress ** 2 * (1 - gestureProgress);
  const t = paced * (.75 + .25 * paced);
  let lo = 0, hi = heroGestureSteps.length - 1;
  while (hi - lo > 1) {
    const middle = (lo + hi) >> 1;
    if (heroGestureSteps[middle] <= t) lo = middle; else hi = middle;
  }
  const span = heroGestureSteps[hi] - heroGestureSteps[lo];
  const fraction = span > 0 ? (t - heroGestureSteps[lo]) / span : 0;
  return (heroTurnFrames - 1 + lo + fraction) / last;
}

// Land the titles at the same poses even when the product's pacing is adjusted.
function scrollProgressAtFrame(index) {
  const frameProgress = index / (heroFrameCount - 1);
  let start = 0;
  let end = 1;
  for (let step = 0; step < 24; step++) {
    const midpoint = (start + end) / 2;
    if (heroFrameProgress(midpoint) < frameProgress) start = midpoint;
    else end = midpoint;
  }
  return end;
}

export const heroGestureTitleLandings = {
  open: scrollProgressAtFrame(heroTurnFrames),
  plunge: scrollProgressAtFrame(spoonEnters),
  savor: scrollProgressAtFrame(savorRevealStart),
};
