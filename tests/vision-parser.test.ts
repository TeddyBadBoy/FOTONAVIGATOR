/**
 * Test suite for Gemini Vision Parser
 * Validates resilience against multiple API response schemas & edge cases
 */

import { outputText, extractJsonFromText, parseVisionResponse } from '../src/utils/visionParser';

interface TestCase {
  name: string;
  run: () => void;
}

const tests: TestCase[] = [
  // -------------------------------------------------------------
  // 1. OutputText extraction tests
  // -------------------------------------------------------------
  {
    name: '1. outputText extracts from direct string',
    run: () => {
      const input = '{"confidence": 90, "samePlace": true}';
      const result = outputText(input);
      if (result !== input) throw new Error(`Expected "${input}", got "${result}"`);
    },
  },
  {
    name: '2. outputText extracts from payload.output_text',
    run: () => {
      const input = { output_text: '{"confidence": 88, "samePlace": true}' };
      const result = outputText(input);
      if (!result.includes('"confidence": 88')) throw new Error(`Failed to extract output_text: ${result}`);
    },
  },
  {
    name: '3. outputText extracts from payload.outputText',
    run: () => {
      const input = { outputText: '{"confidence": 95, "samePlace": true}' };
      const result = outputText(input);
      if (!result.includes('"confidence": 95')) throw new Error(`Failed to extract outputText: ${result}`);
    },
  },
  {
    name: '4. outputText extracts from Interactions API steps[].content[].text',
    run: () => {
      const input = {
        status: 'completed',
        steps: [
          {
            type: 'system_action',
            content: [{ type: 'log', text: 'Processing images...' }],
          },
          {
            type: 'model_output',
            content: [
              {
                type: 'text',
                text: '{"confidence": 92, "samePlace": true, "verdict": "Potwierdzone wejście"}',
              },
            ],
          },
        ],
      };
      const result = outputText(input);
      if (!result.includes('"confidence": 92')) {
        throw new Error(`Failed to extract text from steps structure: ${result}`);
      }
    },
  },
  {
    name: '5. outputText extracts from legacy Interactions output[].content[].text',
    run: () => {
      const input = {
        output: [
          {
            content: [
              {
                type: 'text',
                text: '{"confidence": 84, "samePlace": true, "verdict": "Możliwe miejsce"}',
              },
            ],
          },
        ],
      };
      const result = outputText(input);
      if (!result.includes('"confidence": 84')) {
        throw new Error(`Failed to extract text from legacy output structure: ${result}`);
      }
    },
  },
  {
    name: '6. outputText extracts from standard REST candidates[0].content.parts[0].text',
    run: () => {
      const input = {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '{"confidence": 99, "samePlace": true, "verdict": "Idealne dopasowanie"}',
                },
              ],
            },
          },
        ],
      };
      const result = outputText(input);
      if (!result.includes('"confidence": 99')) {
        throw new Error(`Failed to extract text from candidates structure: ${result}`);
      }
    },
  },

  // -------------------------------------------------------------
  // 2. JSON Extraction & Code Fence Stripping
  // -------------------------------------------------------------
  {
    name: '7. extractJsonFromText parses markdown wrapped json ```json ... ```',
    run: () => {
      const markdown = '```json\n{\n  "confidence": 90,\n  "samePlace": true,\n  "verdict": "OK"\n}\n```';
      const parsed = extractJsonFromText(markdown);
      if (!parsed || parsed.confidence !== 90 || parsed.samePlace !== true) {
        throw new Error(`Failed to parse markdown-wrapped JSON: ${JSON.stringify(parsed)}`);
      }
    },
  },
  {
    name: '8. extractJsonFromText handles conversational prefix and suffix',
    run: () => {
      const raw = 'Oto wyniki szczegółowej analizy:\n{"confidence": 75, "samePlace": true, "verdict": "Kąt 15 stopni w lewo"}\nZapraszam do dalszych testów.';
      const parsed = extractJsonFromText(raw);
      if (!parsed || parsed.confidence !== 75) {
        throw new Error(`Failed to extract JSON with surrounding text: ${JSON.stringify(parsed)}`);
      }
    },
  },

  // -------------------------------------------------------------
  // 3. Full Vision Verification Response Parsing & Normalization
  // -------------------------------------------------------------
  {
    name: '9. parseVisionResponse handles complete valid structure',
    run: () => {
      const raw = {
        output_text: JSON.stringify({
          confidence: 94,
          samePlace: true,
          verdict: '✓ Miejsce potwierdzone. Wejście główne.',
          hint: 'Podejdź 3 kroki do schodów wejściowych.',
          architecture: 'Monumentalna kolumnada zgodna z wzorcem.',
          entrancePath: 'Kamienne stopnie i barierki.',
          vegetation: 'Brak kolidującej zieleni.',
          fixedObjects: 'Latarnie miejskie przy chodniku.',
          viewpoint: 'Kąt patrzenia niemal identyczny ze wzorcem.',
          stableLandmarks: 'Główny portal i rzeźby.',
          conflicts: 'Nieznacznie inne cienie popołudniowe.',
          targetVisible: true,
          target: { x: 0.52, y: 0.61 },
        }),
      };

      const res = parseVisionResponse(raw);
      if (res.confidence !== 94) throw new Error(`Expected confidence 94, got ${res.confidence}`);
      if (res.samePlace !== true) throw new Error('Expected samePlace to be true');
      if (!res.target || res.target.x !== 0.52 || res.target.y !== 0.61) {
        throw new Error(`Target coordinates incorrect: ${JSON.stringify(res.target)}`);
      }
      if (res.targetVisible !== true) throw new Error('Expected targetVisible to be true');
    },
  },
  {
    name: '10. parseVisionResponse clamps confidence outside 0-100 and normalizes types',
    run: () => {
      const overConf = parseVisionResponse({ output_text: '{"confidence": 180, "samePlace": true}' });
      if (overConf.confidence !== 100) throw new Error(`Expected clamped 100, got ${overConf.confidence}`);

      const underConf = parseVisionResponse({ output_text: '{"confidence": -25, "samePlace": false}' });
      if (underConf.confidence !== 0) throw new Error(`Expected clamped 0, got ${underConf.confidence}`);
    },
  },
  {
    name: '11. parseVisionResponse bounds target coordinates to [0..1]',
    run: () => {
      const raw = {
        output_text: JSON.stringify({
          confidence: 88,
          samePlace: true,
          targetVisible: true,
          target: { x: 1.45, y: -0.2 },
        }),
      };
      const res = parseVisionResponse(raw);
      if (!res.target || res.target.x !== 1 || res.target.y !== 0) {
        throw new Error(`Target bounds normalization failed: ${JSON.stringify(res.target)}`);
      }
    },
  },
  {
    name: '12. parseVisionResponse gracefully falls back on empty or malformed input without throwing',
    run: () => {
      const res1 = parseVisionResponse(null);
      if (res1.confidence !== 0 || res1.samePlace !== false || !res1.verdict) {
        throw new Error('Fallback for null failed');
      }

      const res2 = parseVisionResponse('Błąd połączenia 500 lub losowy tekst niebędący JSON');
      if (res2.confidence !== 0 || res2.samePlace !== false || res2.targetVisible !== false) {
        throw new Error('Fallback for non-JSON string failed');
      }
    },
  },
];

// Run all test cases
console.log('====================================================');
console.log('Running Gemini Vision Response Parser Test Suite...');
console.log('====================================================\n');

let passed = 0;
let failed = 0;

for (const test of tests) {
  try {
    test.run();
    console.log(`PASS: ${test.name}`);
    passed++;
  } catch (err: any) {
    console.error(`FAIL: ${test.name}`);
    console.error(`      Error: ${err?.message || err}`);
    failed++;
  }
}

console.log('\n====================================================');
console.log(`Test Summary: ${passed} passed, ${failed} failed (${tests.length} total)`);
console.log('====================================================');

if (failed > 0) {
  process.exit(1);
} else {
  console.log('ALL GEMINI VISION PARSER TESTS PASSED SUCCESSFULLY!\n');
}
