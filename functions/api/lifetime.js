/**
 * Cloudflare Pages Function: /api/lifetime
 * Returns the full daily production history from Enphase.
 * Heavier call — use for full dashboard data refresh.
 * Cached for 1 hour via Cache-Control header.
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'public, max-age=3600',
};

export async function onRequest(context) {
  const { env, request } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }

  try {
    // Refresh access token
    const credentials = btoa(`${env.ENPHASE_CLIENT_ID}:${env.ENPHASE_CLIENT_SECRET}`);
    const tokenRes = await fetch('https://api.enphaseenergy.com/oauth/token', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(env.ENPHASE_REFRESH_TOKEN)}`,
    });

    if (!tokenRes.ok) throw new Error(`Token refresh failed: ${tokenRes.status}`);
    const { access_token } = await tokenRes.json();

    const systemId = env.ENPHASE_SYSTEM_ID || '895180';
    const dataRes = await fetch(
      `https://api.enphaseenergy.com/api/v4/systems/${systemId}/energy_lifetime?key=${env.ENPHASE_API_KEY}`,
      { headers: { 'Authorization': `Bearer ${access_token}` } }
    );

    if (!dataRes.ok) throw new Error(`Enphase API error: ${dataRes.status}`);
    const data = await dataRes.json();

    // Return start_date + daily Wh array + metadata
    return new Response(JSON.stringify({
      start_date:  data.start_date,
      production:  data.production,
      meta:        data.meta,
      fetched_at:  new Date().toISOString(),
    }), { headers: CORS });

  } catch (err) {
    console.error('Lifetime fetch error:', err.message);
    return new Response(
      JSON.stringify({ error: err.message }),
      { status: 502, headers: CORS }
    );
  }
}
