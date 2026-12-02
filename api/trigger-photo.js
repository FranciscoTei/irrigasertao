const { hasStore, readState, writeState } = require('./_store');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Use POST' });
  }
  if (!hasStore()) {
    return res.status(503).json({ error: 'Upstash Redis nao configurado' });
  }

  try {
    const prev = (await readState()) || {};
    await writeState({
      ...prev,
      trigger_photo: true
    });
    return res.status(200).json({ ok: true, queued: true });
  } catch (err) {
    console.error('POST /api/trigger-photo error:', err);
    return res.status(500).json({ error: err.message });
  }
};
