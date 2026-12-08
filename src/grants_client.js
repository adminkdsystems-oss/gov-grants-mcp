const GRANTS_API_URL = 'https://api.grants.gov/v1/api/search2';
const VALID_STATUSES = new Set(['posted', 'forecasted', 'posted|forecasted', 'closed', 'archived']);
const VALID_SORT_BY = new Set(['', 'openDate|desc', 'closeDate|asc']);
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const PAGE_SIZE = 100;
const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [500, 1500, 3500];

function scrubPiiText(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/g, '[redacted-phone]')
    .trim();
}

export function toIsoDate(mmddyyyy) {
  if (typeof mmddyyyy !== 'string') return null;
  const m = mmddyyyy.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[1]}-${m[2]}`;
}

/**
 * Normalize a raw Grants.gov oppHits item into clean, non-PII JSON.
 */
export function normalizeGrantRecord(hit) {
  const rawId = hit?.id;
  const id = (typeof rawId === 'string' || typeof rawId === 'number') ? String(rawId).trim() : '';
  const safeId = /^[A-Za-z0-9_-]+$/.test(id) ? id : '';

  const rawAln = Array.isArray(hit?.alnist)
    ? hit.alnist
    : Array.isArray(hit?.cfdaList)
      ? hit.cfdaList
      : [];
  const cfdaList = rawAln
    .map((x) => {
      if (typeof x === 'string' || typeof x === 'number') return String(x).trim();
      if (x && typeof x === 'object') return String(x.cfdaNumber ?? x.aln ?? '').trim();
      return '';
    })
    .filter((c) => /^\d{2}\.\d{3}$/.test(c) || /^[A-Za-z0-9.-]{3,16}$/.test(c));

  const openDate = typeof hit?.openDate === 'string' && hit.openDate.trim() ? hit.openDate.trim() : null;
  const closeDate = typeof hit?.closeDate === 'string' && hit.closeDate.trim() ? hit.closeDate.trim() : null;

  return {
    opportunityId: safeId,
    opportunityNumber: typeof hit?.number === 'string' ? hit.number.trim() : '',
    title: scrubPiiText(typeof hit?.title === 'string' ? hit.title : ''),
    docType: typeof hit?.docType === 'string' ? hit.docType.trim() : '',
    agencyCode: typeof hit?.agencyCode === 'string' ? hit.agencyCode.trim() : '',
    agencyName: scrubPiiText(typeof hit?.agency === 'string' ? hit.agency : (typeof hit?.agencyName === 'string' ? hit.agencyName : '')),
    status: typeof hit?.oppStatus === 'string' ? hit.oppStatus.trim() : '',
    openDate,
    openDateIso: toIsoDate(openDate),
    closeDate,
    closeDateIso: toIsoDate(closeDate),
    cfdaList,
    url: safeId ? `https://www.grants.gov/search-results-detail/${encodeURIComponent(safeId)}` : '',
    source: 'grants.gov',
    fetchedAt: new Date().toISOString()
  };
}

async function postGrantsPage(payload) {
  let lastErr;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const res = await fetch(GRANTS_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'gov-grants-mcp/0.1'
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20_000)
      });

      if (!res.ok) {
        if (RETRY_STATUSES.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
          const retryAfter = Number(res.headers.get('retry-after'));
          const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 10_000)
            : RETRY_DELAYS_MS[attempt];
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw new Error(`Grants.gov API returned HTTP ${res.status}`);
      }

      const text = await res.text();
      if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
        throw new Error('Grants.gov API response exceeded 5 MB limit');
      }

      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(`Grants.gov returned non-JSON response: ${text.slice(0, 120)}`);
      }

      if (
        (json?.errorcode !== undefined && Number(json.errorcode) !== 0) ||
        (Array.isArray(json?.data?.errorMsgs) && json.data.errorMsgs.length > 0)
      ) {
        throw new Error(`Grants.gov API error (${json?.errorcode ?? 'unknown'}): ${json?.msg || JSON.stringify(json?.data?.errorMsgs)}`);
      }

      return json;
    } catch (err) {
      lastErr = err;
      const isTransient = err?.name === 'TimeoutError' || err?.name === 'AbortError' || err?.code === 'ECONNRESET';
      if (isTransient && attempt < RETRY_DELAYS_MS.length) {
        await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
        continue;
      }
      if (attempt >= RETRY_DELAYS_MS.length || !isTransient) throw err;
    }
  }
  throw lastErr;
}

/**
 * Fetch public federal grant opportunities from Grants.gov search2 API.
 */
export async function fetchGrants(rawOptions = {}) {
  const opts = (rawOptions && typeof rawOptions === 'object' && !Array.isArray(rawOptions)) ? rawOptions : {};
  const keyword = typeof opts.keyword === 'string' ? opts.keyword.trim() : '';
  const rawStatus = typeof opts.oppStatus === 'string' ? opts.oppStatus.trim().toLowerCase() : 'posted';
  const oppStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'posted';
  const agencyCode = typeof opts.agencyCode === 'string' ? opts.agencyCode.trim() : '';
  const aln = typeof opts.aln === 'string' ? opts.aln.trim() : '';
  const rawSort = typeof opts.sortBy === 'string' ? opts.sortBy.trim() : '';
  const sortBy = VALID_SORT_BY.has(rawSort) ? rawSort : '';
  const parsedMax = Number.isFinite(Number(opts.maxItems)) ? Math.floor(Number(opts.maxItems)) : 25;
  const maxItems = Math.min(Math.max(parsedMax, 1), 500);

  const results = [];
  let startRecordNum = 0;

  while (results.length < maxItems) {
    const rows = Math.min(PAGE_SIZE, maxItems - results.length);
    const payload = {
      keyword: keyword || undefined,
      oppStatuses: oppStatus,
      agencies: agencyCode || undefined,
      aln: aln || undefined,
      sortBy: sortBy || undefined,
      rows,
      startRecordNum
    };

    const json = await postGrantsPage(payload);
    const hits = json?.data?.oppHits || json?.oppHits || [];
    if (!Array.isArray(hits) || hits.length === 0) break;

    for (const hit of hits) {
      results.push(normalizeGrantRecord(hit));
      if (results.length >= maxItems) break;
    }

    const hitCount = Number(json?.data?.hitCount ?? json?.hitCount ?? Infinity);
    startRecordNum += hits.length;
    if (results.length >= hitCount || hits.length < rows) break;
  }

  return results;
}