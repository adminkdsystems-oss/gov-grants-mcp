import { Actor } from 'apify';
import { fetchGrants } from './grants_client.js';
import {
  PPE_EVENT_NAME,
  computeEffectiveMaxItems,
  sliceToChargedCount
} from './freemium.js';

await Actor.init();

try {
  const rawInput = await Actor.getInput();
  const safeInput = (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) ? rawInput : {};
  const {
    keyword = 'technology',
    oppStatus = 'posted',
    agencyCode = '',
    aln = '',
    sortBy = 'openDate|desc',
    maxItems = 25
  } = safeInput;

  const env = Actor.getEnv?.() || {};
  const chargingManager = Actor.getChargingManager?.() || null;
  const {
    isFreePlatformUser,
    isPpe,
    requestedMax,
    effectiveMax
  } = await computeEffectiveMaxItems({
    requestedMax: maxItems,
    isAtHome: env.isAtHome,
    userIsPaying: env.userIsPaying ?? process.env.APIFY_USER_IS_PAYING,
    chargingManager
  });

  if (effectiveMax <= 0) {
    await Actor.setStatusMessage('Spending limit reached before fetching grants.');
    await Actor.exit();
  } else {
    const records = await fetchGrants({
      keyword,
      oppStatus,
      agencyCode,
      aln,
      sortBy,
      maxItems: effectiveMax
    });

    let recordsToPush = records;
    if (isPpe && records.length > 0) {
      const chargeResult = await Actor.charge({ eventName: PPE_EVENT_NAME, count: records.length });
      recordsToPush = sliceToChargedCount(records, chargeResult, true);
    }

    if (recordsToPush.length > 0) {
      await Actor.pushData(recordsToPush);
    }

    if (isFreePlatformUser && requestedMax > 25) {
      const msg = `Free plan trial limit: returned ${recordsToPush.length} of ${requestedMax} requested grants (max 25 per free run). Upgrade to a paid Apify plan for up to 500 grants per run.`;
      console.warn(msg);
      await Actor.setStatusMessage(msg);
    }

    console.log(`Fetched ${recordsToPush.length} public grant opportunities from Grants.gov.`);
    await Actor.exit();
  }
} catch (err) {
  console.error('Grants.gov Actor failed:', err?.message || err);
  await Actor.fail(err?.message || 'Failed to fetch Grants.gov opportunities.');
}