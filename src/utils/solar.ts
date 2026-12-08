/**
 * Offline astronomical solar azimuth, elevation, and shadow chronolocation calculator.
 * Uses NOAA simplified solar position equations (~0.01° accuracy, zero network calls).
 */

import { bearingToCardinal } from './geo';

export interface SolarPositionResult {
  azimuthDeg: number;
  azimuthCardinal: string;
  elevationDeg: number;
  shadowAzimuthDeg: number;
  shadowCardinal: string;
  /** Length of shadow cast by a 1-meter vertical pole (null when sun is below horizon) */
  shadowLengthRatio: number | null;
  isDaylight: boolean;
  phaseLabelPl: string;
}

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/**
 * Computes solar azimuth (0° = North, 90° = East, 180° = South, 270° = West),
 * elevation angle above horizon, and opposite shadow direction for any GPS coordinate and timestamp.
 */
export function calculateSolarPosition(
  lat: number,
  lng: number,
  date: Date
): SolarPositionResult {
  // Julian Day from Unix ms
  const julianDay = date.getTime() / 86400000 + 2440587.5;
  const jc = (julianDay - 2451545.0) / 36525.0;

  // Geometric mean longitude & anomaly of the sun (deg)
  const geomMeanLongSun = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360;
  const geomMeanAnomSun = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const eccentEarthOrbit = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);

  const sunEqOfCtr =
    Math.sin(geomMeanAnomSun * RAD) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * geomMeanAnomSun * RAD) * (0.019993 - 0.000101 * jc) +
    Math.sin(3 * geomMeanAnomSun * RAD) * 0.000289;

  const sunTrueLong = geomMeanLongSun + sunEqOfCtr;
  const omega = 125.04 - 1934.136 * jc;
  const sunAppLong = sunTrueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);

  // Mean & corrected obliquity of the ecliptic
  const meanObliqEcliptic =
    23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const obliqCorr = meanObliqEcliptic + 0.00256 * Math.cos(omega * RAD);

  // Solar declination
  const declRad = Math.asin(Math.sin(obliqCorr * RAD) * Math.sin(sunAppLong * RAD));

  // Equation of time (minutes)
  const varY = Math.tan((obliqCorr / 2) * RAD) ** 2;
  const eqOfTime =
    4 *
    DEG *
    (varY * Math.sin(2 * geomMeanLongSun * RAD) -
      2 * eccentEarthOrbit * Math.sin(geomMeanAnomSun * RAD) +
      4 * eccentEarthOrbit * varY * Math.sin(geomMeanAnomSun * RAD) * Math.cos(2 * geomMeanLongSun * RAD) -
      0.5 * varY * varY * Math.sin(4 * geomMeanLongSun * RAD) -
      1.25 * eccentEarthOrbit * eccentEarthOrbit * Math.sin(2 * geomMeanAnomSun * RAD));

  // True solar time (minutes) from UTC
  const utcMinutes =
    date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const trueSolarTime = ((utcMinutes + eqOfTime + 4 * lng) % 1440 + 1440) % 1440;

  // Hour angle (degrees)
  const hourAngleDeg = trueSolarTime / 4 < 0 ? trueSolarTime / 4 + 180 : trueSolarTime / 4 - 180;

  const latRad = lat * RAD;
  const cosZenith = Math.min(
    1,
    Math.max(
      -1,
      Math.sin(latRad) * Math.sin(declRad) +
        Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleDeg * RAD)
    )
  );
  const zenithRad = Math.acos(cosZenith);
  const zenithDeg = zenithRad * DEG;
  const rawElevation = 90 - zenithDeg;

  // Approximate atmospheric refraction correction
  let refraction = 0;
  if (rawElevation > 85) {
    refraction = 0;
  } else if (rawElevation > 5) {
    const t = Math.tan(rawElevation * RAD);
    refraction = (58.1 / t - 0.07 / t ** 3 + 0.000086 / t ** 5) / 3600;
  } else if (rawElevation > -0.575) {
    refraction =
      (1735 +
        rawElevation *
          (-518.2 + rawElevation * (103.4 + rawElevation * (-12.79 + rawElevation * 0.711)))) /
      3600;
  } else {
    refraction = -20.772 / Math.tan(rawElevation * RAD) / 3600;
  }

  const elevationDeg = Number((rawElevation + refraction).toFixed(1));

  // Solar azimuth (clockwise from true North)
  let azimuthDeg = 0;
  const denom = Math.cos(latRad) * Math.sin(zenithRad);
  if (Math.abs(denom) > 1e-6) {
    const cosAz = Math.min(
      1,
      Math.max(
        -1,
        (Math.sin(latRad) * cosZenith - Math.sin(declRad)) / denom
      )
    );
    const az = Math.acos(cosAz) * DEG;
    azimuthDeg = hourAngleDeg > 0 ? (az + 180) % 360 : (540 - az) % 360;
  }
  azimuthDeg = Number(((azimuthDeg % 360) + 360) % 360);
  const roundedAzimuth = Math.round(azimuthDeg);
  const shadowAzimuthDeg = (roundedAzimuth + 180) % 360;

  const isDaylight = elevationDeg > 0;
  let shadowLengthRatio: number | null = null;
  if (elevationDeg > 1) {
    shadowLengthRatio = Number((1 / Math.tan(elevationDeg * RAD)).toFixed(2));
  } else if (elevationDeg > 0) {
    shadowLengthRatio = 57.3; // Extreme low grazing shadow
  }

  let phaseLabelPl = 'Noc (brak cienia słonecznego)';
  if (elevationDeg > 15) {
    phaseLabelPl = 'Światło dzienne · wyraźny cień';
  } else if (elevationDeg > 0) {
    phaseLabelPl = 'Złota godzina · długi, ostry cień';
  } else if (elevationDeg > -6) {
    phaseLabelPl = 'Zmierzch cywilny · rozproszone światło';
  } else if (elevationDeg > -12) {
    phaseLabelPl = 'Zmierzch żeglarski';
  }

  return {
    azimuthDeg: roundedAzimuth,
    azimuthCardinal: bearingToCardinal(roundedAzimuth),
    elevationDeg,
    shadowAzimuthDeg,
    shadowCardinal: bearingToCardinal(shadowAzimuthDeg),
    shadowLengthRatio,
    isDaylight,
    phaseLabelPl,
  };
}
