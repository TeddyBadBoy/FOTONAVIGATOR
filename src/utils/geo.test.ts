import {
  bearingToCardinal,
  escapeXml,
  formatCoordinatesBySystem,
  formatCoordinatesDMS,
  formatCoordinatesMGRS,
  formatCoordinatesUTM,
  formatWalkingEta,
  parseSmartCoordinates,
} from './geo';
import { calculateSolarPosition } from './solar';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

console.log('Testing Geo & Solar Chronolocation Utilities...');

// 1. Plain decimal coordinates
const p1 = parseSmartCoordinates('52.185114, 21.070855');
assert(p1 !== null && Math.abs(p1.lat - 52.185114) < 1e-6 && Math.abs(p1.lng - 21.070855) < 1e-6, 'Should parse decimal pair');
assert(p1!.format === 'decimal', 'Format should be decimal');
console.log('  ✓ PASS: 1. Decimal coordinate parsing');

// 2. DMS coordinates
const p2 = parseSmartCoordinates(`52°11'14.4"N 21°01'22.3"E`);
assert(p2 !== null && p2.format === 'dms', 'Should parse DMS string');
assert(Math.abs(p2!.lat - 52.187333) < 0.001 && Math.abs(p2!.lng - 21.022861) < 0.001, 'DMS conversion should be accurate');
console.log('  ✓ PASS: 2. DMS coordinate parsing');

// 3. Google Maps URLs (@lat,lng and !3d...!4d...)
const p3 = parseSmartCoordinates('https://www.google.com/maps/place/Test/@52.23195,21.00672,17z/data=!3m1!4b1!4m6!3m5!1s0x0!8m2!3d52.231838!4d21.005995');
assert(p3 !== null && p3.format === 'google-maps-url', 'Should parse Google Maps URL');
assert(Math.abs(p3!.lat - 52.231838) < 1e-6 && Math.abs(p3!.lng - 21.005995) < 1e-6, 'Should prefer !3d!4d pin over viewport @lat,lng');
console.log('  ✓ PASS: 3. Google Maps URL pin parsing');

// 4. geo: URI
const p4 = parseSmartCoordinates('geo:54.35063,18.65778?z=19');
assert(p4 !== null && p4.format === 'geo-uri' && Math.abs(p4.lat - 54.35063) < 1e-6, 'Should parse geo: URI');
console.log('  ✓ PASS: 4. geo: URI parsing');

// 5. Reject out-of-range coordinates
const pInvalid = parseSmartCoordinates('99.123, 210.456');
assert(pInvalid === null, 'Should reject out-of-range coordinates');
console.log('  ✓ PASS: 5. Invalid coordinate rejection');

// 6. Cardinal directions & DMS formatting & XML escaping & ETA
assert(bearingToCardinal(0) === 'N', '0° -> N');
assert(bearingToCardinal(90) === 'E', '90° -> E');
assert(bearingToCardinal(180) === 'S', '180° -> S');
assert(bearingToCardinal(270) === 'W', '270° -> W');
assert(bearingToCardinal(315) === 'NW', '315° -> NW');

const dmsFormatted = formatCoordinatesDMS(52.23195, 21.00672);
assert(dmsFormatted.includes('52°13') && dmsFormatted.endsWith('E'), 'formatCoordinatesDMS should output valid DMS');

const escaped = escapeXml(`A & B <tag> "quoted" 'single'`);
assert(escaped === 'A &amp; B &lt;tag&gt; &quot;quoted&quot; &apos;single&apos;', 'escapeXml should escape all 5 XML entities');

assert(formatWalkingEta(4) === '< 10 s', '4m ETA should be < 10 s');
assert(formatWalkingEta(135).includes('min'), '135m ETA should be in minutes');
console.log('  ✓ PASS: 6. Cardinal, DMS, XML escaping, and walking ETA');

// 7. Offline Solar Chronolocation (Warsaw summer solar noon ~10:36 UTC -> sun due South ~180°, high elevation)
const summerNoon = new Date('2025-06-21T10:36:00Z');
const solarNoon = calculateSolarPosition(52.23, 21.01, summerNoon);
assert(solarNoon.isDaylight === true, 'Summer noon in Warsaw must be daylight');
assert(solarNoon.azimuthDeg >= 170 && solarNoon.azimuthDeg <= 190, `Summer noon azimuth should be near 180°, got ${solarNoon.azimuthDeg}`);
assert(solarNoon.elevationDeg > 55 && solarNoon.elevationDeg < 65, `Summer solstice elevation in Warsaw should be ~61°, got ${solarNoon.elevationDeg}`);
assert(solarNoon.shadowAzimuthDeg >= 350 || solarNoon.shadowAzimuthDeg <= 10, `Shadow should point North (~0°), got ${solarNoon.shadowAzimuthDeg}`);
assert(solarNoon.shadowLengthRatio !== null && solarNoon.shadowLengthRatio < 1, 'High summer sun should cast short shadow (< 1m per 1m pole)');

// Winter midnight in Warsaw -> not daylight
const winterMidnight = new Date('2025-12-21T23:00:00Z');
const solarNight = calculateSolarPosition(52.23, 21.01, winterMidnight);
assert(solarNight.isDaylight === false && solarNight.shadowLengthRatio === null, 'Winter midnight should have no daylight shadow');
console.log('  ✓ PASS: 7. Offline NOAA solar & shadow chronolocation math');

// 8. Google Plus Codes (full, Polish city, and truncated Cyrillic "636H+99W Варш...")
const pcFull = parseSmartCoordinates('9G43636H+99W');
assert(pcFull !== null && pcFull.format === 'plus-code', 'Should parse full Plus Code');
assert(Math.abs(pcFull!.lat - 52.210988) < 0.0001 && Math.abs(pcFull!.lng - 21.078453) < 0.0001, `Full Plus Code decode mismatch: ${pcFull?.lat}, ${pcFull?.lng}`);

const pcWarsawPl = parseSmartCoordinates('636H+99W Warszawa');
assert(pcWarsawPl !== null && pcWarsawPl.fullPlusCode === '9G43636H+99W', 'Should recover short Plus Code with Warsaw PL');
assert(Math.abs(pcWarsawPl!.lat - 52.210988) < 0.0001 && Math.abs(pcWarsawPl!.lng - 21.078453) < 0.0001, 'Short Plus Code PL decode accurate');

const pcWarsawCyrTrunc = parseSmartCoordinates('636H+99W Варш...');
assert(pcWarsawCyrTrunc !== null && pcWarsawCyrTrunc.fullPlusCode === '9G43636H+99W', 'Should recover short Plus Code with truncated Cyrillic Варш...');
assert(pcWarsawCyrTrunc!.resolvedCity === 'Warszawa', 'Should resolve truncated Cyrillic prefix to Warszawa');
console.log('  ✓ PASS: 8. Google Plus Code decoding (full, PL, truncated Cyrillic)');

// 9. Geodetic UTM & MGRS formatting (Warsaw area: 52.063294, 21.008037 -> Zone 34U)
const utmStr = formatCoordinatesUTM(52.063294, 21.008037);
assert(utmStr.startsWith('34U '), `Expected UTM zone 34U for Warsaw, got ${utmStr}`);
assert(utmStr.includes('E ') && utmStr.endsWith('N'), `Invalid UTM format: ${utmStr}`);

const mgrsStr = formatCoordinatesMGRS(52.063294, 21.008037);
assert(/^34U [A-Z]{2} \d{5} \d{5}$/.test(mgrsStr), `Invalid MGRS format: ${mgrsStr}`);

const wgsBySys = formatCoordinatesBySystem(52.063294, 21.008037, 'WGS84');
assert(wgsBySys === '52.063294, 21.008037', `Unexpected WGS84 output: ${wgsBySys}`);
console.log(`  ✓ PASS: 9. Geodetic UTM (${utmStr}) & MGRS (${mgrsStr}) formatting`);

console.log('ALL GEO & SOLAR TESTS PASSED SUCCESSFULLY!');
