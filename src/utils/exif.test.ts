/**
 * Unit test for EXIF & XMP GPS extraction
 */
import { parseExifGpsFromDataView, parseXmpGps } from './exif';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

console.log('Testing EXIF & XMP GPS Parser...');

// Test 1: Empty or non-JPEG buffer
const emptyView = new DataView(new ArrayBuffer(10));
assert(parseExifGpsFromDataView(emptyView) === null, 'Should return null for empty buffer');
console.log('  ✓ PASS: 1. Empty/Non-JPEG buffer handling');

// Test 2: Valid synthetic EXIF JPEG with GPS tags
const buffer = new ArrayBuffer(256);
const view = new DataView(buffer);

// 0xFFD8 (SOI)
view.setUint16(0, 0xffd8, false);

// 0xFFE1 (APP1)
view.setUint16(2, 0xffe1, false);
view.setUint16(4, 250, false); // Length

// "Exif\0\0"
view.setUint32(6, 0x45786966, false);
view.setUint16(10, 0x0000, false);

// TIFF Header at offset 12 (II = 0x4949 little-endian)
const tiff = 12;
view.setUint16(tiff, 0x4949, true); // Little endian
view.setUint16(tiff + 2, 0x002a, true); // Magic 42
view.setUint32(tiff + 4, 8, true); // IFD0 offset (relative to TIFF) -> 12 + 8 = 20

// IFD0 at offset 20: 1 entry
const ifd0 = tiff + 8;
view.setUint16(ifd0, 1, true); // 1 tag
view.setUint16(ifd0 + 2, 0x8825, true); // Tag: GPS IFD pointer
view.setUint16(ifd0 + 4, 4, true); // Type LONG
view.setUint32(ifd0 + 6, 1, true); // Count 1
view.setUint32(ifd0 + 10, 26, true); // GPS IFD Offset = 26 relative to TIFF -> 12 + 26 = 38

// GPS IFD at offset 38: 4 entries
const gps = tiff + 26;
view.setUint16(gps, 4, true); // 4 tags

// Tag 1: 0x0001 GPSLatitudeRef ('N' = 78)
view.setUint16(gps + 2, 0x0001, true);
view.setUint16(gps + 4, 2, true); // ASCII
view.setUint32(gps + 6, 2, true);
view.setUint8(gps + 10, 'N'.charCodeAt(0));

// Tag 2: 0x0002 GPSLatitude (3 RATIONALs at offset 90 relative to TIFF -> 12 + 90 = 102)
view.setUint16(gps + 14, 0x0002, true);
view.setUint16(gps + 16, 5, true); // RATIONAL
view.setUint32(gps + 18, 3, true);
view.setUint32(gps + 22, 90, true); // Offset

// Tag 3: 0x0003 GPSLongitudeRef ('E' = 69)
view.setUint16(gps + 26, 0x0003, true);
view.setUint16(gps + 28, 2, true); // ASCII
view.setUint32(gps + 30, 2, true);
view.setUint8(gps + 34, 'E'.charCodeAt(0));

// Tag 4: 0x0004 GPSLongitude (3 RATIONALs at offset 120 relative to TIFF -> 12 + 120 = 132)
view.setUint16(gps + 38, 0x0004, true);
view.setUint16(gps + 40, 5, true); // RATIONAL
view.setUint32(gps + 42, 3, true);
view.setUint32(gps + 46, 120, true); // Offset

// Latitude data at tiff + 90: 52° 11' 6.41" (52/1, 11/1, 641/100)
const latData = tiff + 90;
view.setUint32(latData, 52, true);
view.setUint32(latData + 4, 1, true);
view.setUint32(latData + 8, 11, true);
view.setUint32(latData + 12, 1, true);
view.setUint32(latData + 16, 641, true);
view.setUint32(latData + 20, 100, true);

// Longitude data at tiff + 120: 21° 4' 15.08" (21/1, 4/1, 1508/100)
const lngData = tiff + 120;
view.setUint32(lngData, 21, true);
view.setUint32(lngData + 4, 1, true);
view.setUint32(lngData + 8, 4, true);
view.setUint32(lngData + 12, 1, true);
view.setUint32(lngData + 16, 1508, true);
view.setUint32(lngData + 20, 100, true);

const parsedGps = parseExifGpsFromDataView(view);
assert(parsedGps !== null, 'GPS result should not be null');
assert(Math.abs(parsedGps!.lat - 52.185114) < 0.001, `Lat should be ~52.185, got ${parsedGps!.lat}`);
assert(Math.abs(parsedGps!.lng - 21.070855) < 0.001, `Lng should be ~21.070, got ${parsedGps!.lng}`);
console.log('  ✓ PASS: 2. Parsed valid GPS EXIF coordinates:', parsedGps);

// Test 3: XMP GPS XML parsing
const sampleXmp = `
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/"
      exif:GPSLatitude="52.187331"
      exif:GPSLongitude="21.022854"
      exif:GPSLatitudeRef="N"
      exif:GPSLongitudeRef="E"/>
  </rdf:RDF>
</x:xmpmeta>
`;
const xmpResult = parseXmpGps(sampleXmp);
assert(xmpResult !== null, 'XMP result should not be null');
assert(Math.abs(xmpResult!.lat - 52.187331) < 0.00001, `XMP lat mismatch: ${xmpResult!.lat}`);
assert(Math.abs(xmpResult!.lng - 21.022854) < 0.00001, `XMP lng mismatch: ${xmpResult!.lng}`);
console.log('  ✓ PASS: 3. Parsed valid XMP GPS tags:', xmpResult);

console.log('All EXIF/XMP tests passed successfully!');
