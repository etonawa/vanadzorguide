const minute = 60_000;

export async function cachedReading(cache, cacheKey, fetchReading, usable) {
  const unavailable = () => Response.json({ unavailable: true }, {
    status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '300' },
  });
  if (!cache) return unavailable();
  const now = Date.now();
  let saved;
  try {
    saved = await cache.get(cacheKey, 'json');
  } catch {
    return unavailable();
  }
  let data = saved?.data;
  if (!saved || now >= saved.retryAt) {
    // Keep only a safe diagnostic in KV. Fetch errors can contain the URL and key.
    const result = await fetchReading(now).catch(() => ({ failure: 'Request failed' }));
    data = result.data ?? data;
    const retryAt = now + (result.failure ? 5 : 15) * minute;
    try {
      await cache.put(cacheKey, JSON.stringify({ ...result, data, retryAt }), { expirationTtl: 10800 });
    } catch {
      // Concurrent refreshes can hit KV's per-key write limit.
    }
  }
  if (!usable(data, now)) return unavailable();
  return Response.json(data, { headers: { 'Cache-Control': 'public, max-age=60' } });
}
