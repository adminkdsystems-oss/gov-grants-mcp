export const FREE_CAP = 25;
export const PAID_CAP = 500;
export const PPE_EVENT_NAME = 'grant-item';

/**
 * Compute effective maxItems using ONLY platform-verified environment flags
 * (never untrusted Actor input) and optional ChargingManager budget limits.
 */
export async function computeEffectiveMaxItems({
  requestedMax,
  isAtHome = false,
  userIsPaying = false,
  chargingManager = null
} = {}) {
  const isFreePlatformUser = Boolean(isAtHome) && userIsPaying !== '1' && userIsPaying !== true;
  const hardCap = isFreePlatformUser ? FREE_CAP : PAID_CAP;
  const parsed = Number.isFinite(Number(requestedMax)) ? Math.floor(Number(requestedMax)) : FREE_CAP;
  let effectiveMax = Math.min(Math.max(parsed, 1), hardCap);

  const isPpe = Boolean(chargingManager?.getPricingInfo?.()?.isPayPerEvent);
  if (isPpe && typeof chargingManager?.calculateMaxEventChargeCountWithinLimit === 'function') {
    const affordable = await chargingManager.calculateMaxEventChargeCountWithinLimit(PPE_EVENT_NAME);
    if (typeof affordable === 'number' && Number.isFinite(affordable) && affordable >= 0) {
      effectiveMax = Math.min(effectiveMax, Math.floor(affordable));
    }
  }

  return {
    isFreePlatformUser,
    isPpe,
    requestedMax: parsed,
    effectiveMax
  };
}

/**
 * Slice records strictly to chargedCount when Pay-Per-Event is active so
 * partial-budget runs can never extract unpaid rows.
 */
export function sliceToChargedCount(records, chargeResult, isPpe) {
  if (!isPpe) return records;
  const count = typeof chargeResult?.chargedCount === 'number'
    ? Math.max(0, Math.floor(chargeResult.chargedCount))
    : 0;
  return records.slice(0, count);
}