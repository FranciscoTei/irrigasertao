const { hasBlobToken, readState, writeState } = require('./_store');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (!hasBlobToken()) {
    return res.status(503).json({
      error: 'Vercel Blob nao configurado',
      online: false,
      blob_configured: false
    });
  }

  // POST /api/status -> Heartbeat leve do ESP32-CAM (a cada 15s)
  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const prev = (await readState()) || {};

      const nextState = {
        ...prev,
        soil_moisture: Number(body.soil_moisture ?? prev.soil_moisture ?? 0),
        soil_analog: Boolean(body.soil_analog ?? prev.soil_analog ?? false),
        soil_dry: Boolean(body.soil_dry ?? prev.soil_dry ?? false),
        watering: Boolean(body.watering ?? prev.watering ?? false),
        water_used_ml: Number(body.water_used_ml ?? prev.water_used_ml ?? 0),
        photo_count: Number(body.photo_count ?? prev.photo_count ?? 0),
        last_seen_ms: Date.now(),
        last_updated: prev.last_updated || new Date().toISOString()
      };

      await writeState(nextState);

      return res.status(200).json({
        ok: true,
        trigger_photo: Boolean(prev.trigger_photo)
      });
    } catch (err) {
      console.error('POST /api/status error:', err);
      return res.status(500).json({ error: err.message });
    }
  }

  // GET /api/status -> Leitura para o painel web
  try {
    const state = await readState();
    if (!state) {
      return res.status(200).json({
        online: false,
        soil_moisture: 0,
        soil_dry: false,
        watering: false,
        water_used_ml: 0,
        photo_count: 0,
        has_photo: false,
        last_updated: null
      });
    }

    const lastSeen = Number(state.last_seen_ms || 0);
    const online = Date.now() - lastSeen < 10 * 60 * 1000; // Online se comunicou nos ultimos 10 min

    return res.status(200).json({
      online,
      soil_moisture: Number(state.soil_moisture || 0),
      soil_analog: Boolean(state.soil_analog),
      soil_dry: Boolean(state.soil_dry),
      watering: Boolean(state.watering),
      water_used_ml: Number(state.water_used_ml || 0),
      photo_count: Number(state.photo_count || 0),
      has_photo: Boolean(state.photo_url),
      photo_url: state.photo_url || null,
      last_updated: state.last_updated || null
    });
  } catch (err) {
    console.error('GET /api/status error:', err);
    return res.status(500).json({ error: err.message });
  }
};
