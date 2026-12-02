const { hasBlobToken, readState } = require('./_store');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (!hasBlobToken()) {
    return res.status(200).json({ photos: [] });
  }

  try {
    const state = await readState();
    const photos = state && Array.isArray(state.gallery) ? state.gallery : [];
    return res.status(200).json({ photos });
  } catch (err) {
    console.error('GET /api/gallery-list error:', err);
    return res.status(200).json({ photos: [] });
  }
};
