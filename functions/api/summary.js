/**
 * Cloudflare Pages Function: /api/summary
 * Proxies to Enphase API — returns live system summary.
 *
 * Required environment variables (set in Cloudflare Pages → Settings → Environment Variables):
 *   ENPHASE_CLIENT_ID      a8ee2be2165b0ad08c92b98aea9f5cb9
 *   ENPHASE_CLIENT_SECRET  0cf44250e51cbb7ed9d7f7a30b81e08b
 *   ENPHASE_API_KEY        0f3cb8d3eb127f2fa5fcaaf9e8f8a5c3
 *   ENPHASE_REFRESH_TOKEN  <your current refresh token>
 *   ENPHASE_SYSTEM_ID      895180
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Content-Type': 'application/json',
};

export async function onRequest(context) {
  const { env, request } = context;

  // Handle CORS preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }

  try {
    // ── Step 1: Refresh the access token ──────────────────────────
    const credentials = btoa(`${env.ENPHASE_CLIENT_ID}:${env.ENPHASE_CLIENT_SECRET}`);
    const tokenRes = await fetch('https://api.enphaseenergy.com/oauth/token', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(env.ENPHASE_REFRESH_TOKEN)}`,
    });

    if (!tokenRes.ok) {
      const err = await tokenRes.text();
      throw new Error(`Token refresh failed (${tokenRes.status}): ${err}`);
    }

    const { access_token } = await tokenRes.json();
    const systemId = env.ENPHASE_SYSTEM_ID || '895180';
    const authHeader = { 'Authorization': `Bearer ${access_token}` };
    const keyParam = `key=${env.ENPHASE_API_KEY}`;
    const base = `https://api.enphaseenergy.com/api/v4/systems/${systemId}`;

    // ── Step 2: Fetch summary + today's production in parallel ────
    const [summaryRes, todayRes] = await Promise.all([
      fetch(`${base}/summary?${keyParam}`, { headers: authHeader }),
      fetch(`${base}/energy_lifetime?${keyParam}&start_date=${today()}&end_date=${today()}`, { headers: authHeader }),
    ]);

    const summary = await summaryRes.json();
    const todayData = todayRes.ok ? await todayRes.json() : null;

    // Today's kWh: from energy_lifetime (most accurate) or summary fallback
    const todayKwh = todayData?.production?.length
      ? +(todayData.production.reduce((a, b) => a + b, 0) / 1000).toFixed(2)
      : +(summary.energy_today / 1000).toFixed(2);

    const payload = {
      current_power_w:  summary.current_power ?? 0,
      current_power_kw: +((summary.current_power ?? 0) / 1000).toFixed(2),
      energy_today_kwh: todayKwh,
      energy_lifetime_kwh: +(summary.energy_lifetime / 1000).toFixed(1),
      last_report_at:   summary.last_report_at,
      last_report_iso:  new Date(summary.last_report_at * 1000).toISOString(),
      status:           summary.status,
      modules:          summary.modules,
      size_w:           summary.size_w,
      fetched_at:       new Date().toISOString(),
    };

    return new Response(JSON.stringify(payload), { headers: CORS });

  } catch (err) {
    console.error('Enphase proxy error:', err.message);
    return new Response(
      JSON.stringify({ error: err.message, fetched_at: new Date().toISOString() }),
      { status: 502, headers: CORS }
    );
  }
}

function today() {
  return new Date().toISOString().slice(0, 10);
}
