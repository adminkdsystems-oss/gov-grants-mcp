import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchGrants, normalizeGrantRecord, toIsoDate } from '../src/grants_client.js';
import { computeEffectiveMaxItems, sliceToChargedCount } from '../src/freemium.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ACTOR_ROOT = path.resolve(__dirname, '..');

// 1. Verify package-lock.json parses cleanly without UTF-8 BOM & LICENSE exists
const lockRaw = fs.readFileSync(path.join(ACTOR_ROOT, 'package-lock.json'), 'utf8');
assert.ok(!lockRaw.startsWith('\uFEFF'), 'package-lock.json must not have UTF-8 BOM');
JSON.parse(lockRaw);
assert.ok(fs.existsSync(path.join(ACTOR_ROOT, 'LICENSE')), 'LICENSE must exist');

// 2. Verify .actor/actor.json & dataset_schema.json compliance
const actorJson = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, '.actor', 'actor.json'), 'utf8'));
assert.equal(actorJson.permissions, 'LIMITED_PERMISSIONS', 'actor.json must enforce LIMITED_PERMISSIONS');
assert.equal(actorJson.defaultMemoryMbytes, 256, 'actor.json must pin defaultMemoryMbytes to 256');
assert.equal(actorJson.storages?.dataset, './dataset_schema.json', 'actor.json must link dataset_schema.json');
assert.ok(fs.existsSync(path.join(ACTOR_ROOT, '.actor', 'dataset_schema.json')), 'dataset_schema.json must exist');

// 3. Verify ignore files exist
for (const ignoreFile of ['.gitignore', '.dockerignore', '.actorignore']) {
  assert.ok(fs.existsSync(path.join(ACTOR_ROOT, ignoreFile)), `${ignoreFile} must exist`);
}

// 4. Verify .actor/input_schema.json has default + prefill on every field & nullable on optional strings
const inputSchema = JSON.parse(fs.readFileSync(path.join(ACTOR_ROOT, '.actor', 'input_schema.json'), 'utf8'));
for (const [field, spec] of Object.entries(inputSchema.properties || {})) {
  assert.ok('default' in spec, `Missing default on input field: ${field}`);
  assert.ok('prefill' in spec, `Missing prefill on input field: ${field}`);
}
assert.equal(inputSchema.properties.keyword.nullable, true, 'keyword must be nullable for MCP agents');
assert.equal(inputSchema.properties.agencyCode.nullable, true, 'agencyCode must be nullable for MCP agents');
assert.equal(inputSchema.properties.aln.nullable, true, 'aln must be nullable for MCP agents');
assert.ok(inputSchema.properties.oppStatus.enum.includes('posted|forecasted'), 'oppStatus must support posted|forecasted');

// 5. Verify normalizeGrantRecord (alnist mapping, docType, ISO dates, PII scrubbing)
assert.equal(toIsoDate('01/06/2026'), '2026-01-06');
const sample = normalizeGrantRecord({
  id: '350001',
  number: 'NSF-26-001',
  title: 'Example Public Tech Grant contact@example.gov',
  docType: 'synopsis',
  agencyCode: 'NSF',
  agency: 'National Science Foundation',
  oppStatus: 'posted',
  openDate: '01/01/2026',
  closeDate: '06/01/2026',
  alnist: ['47.070']
});
assert.equal(sample.opportunityId, '350001');
assert.equal(sample.docType, 'synopsis');
assert.equal(sample.openDateIso, '2026-01-01');
assert.equal(sample.closeDateIso, '2026-06-01');
assert.deepEqual(sample.cfdaList, ['47.070']);
assert.ok(!sample.title.includes('contact@example.gov'), 'PII email should be redacted');

// 6. Verify Freemium & partial-charge security invariants
const freeClamp = await computeEffectiveMaxItems({ requestedMax: 500, isAtHome: true, userIsPaying: '0' });
assert.equal(freeClamp.isFreePlatformUser, true);
assert.equal(freeClamp.effectiveMax, 25, 'Free platform users must be clamped to 25');

const paidClamp = await computeEffectiveMaxItems({ requestedMax: 500, isAtHome: true, userIsPaying: '1' });
assert.equal(paidClamp.isFreePlatformUser, false);
assert.equal(paidClamp.effectiveMax, 500, 'Paid platform users must allow 500');

const localRun = await computeEffectiveMaxItems({ requestedMax: 100, isAtHome: false, userIsPaying: '0' });
assert.equal(localRun.effectiveMax, 100, 'Local/offline runs should not be capped at 25');

const sliced = sliceToChargedCount([1, 2, 3, 4, 5], { chargedCount: 2 }, true);
assert.deepEqual(sliced, [1, 2], 'PPE partial budget must slice pushed records to chargedCount');

console.log('Offline schema, security & unit checks passed.');

// 7. Optional live Grants.gov API smoke test
if (process.argv.includes('--live')) {
  const records = await fetchGrants({ keyword: 'technology', oppStatus: 'posted', sortBy: 'openDate|desc', maxItems: 5 });
  assert.ok(records.length > 0, 'Expected at least 1 live grant record from Grants.gov');
  console.log(`Live Grants.gov API check passed: pulled ${records.length} records.`);
  for (const r of records.slice(0, 2)) {
    console.log(`- [${r.agencyCode}] ${r.title} | Type: ${r.docType} | CFDA: ${r.cfdaList.join(',') || 'none'} | Open: ${r.openDateIso || r.openDate}`);
  }
}