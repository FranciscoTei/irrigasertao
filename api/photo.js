const { LATEST_PHOTO_PATH, hasBlobToken, list } = require('./_store');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (!hasBlobToken()) {
    return res.redirect(302, '/photo.svg');
  }

  try {
    const { blobs } = await list({ prefix: LATEST_PHOTO_PATH, limit: 5 });
    const match = blobs.find((b) => b.pathname === LATEST_PHOTO_PATH);
    if (!match) {
      return res.redirect(302, '/photo.svg');
    }

    const upstream = await fetch(`${match.url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!upstream.ok) {
      return res.redirect(302, '/photo.svg');
    }

    const arrayBuf = await upstream.arrayBuffer();
    res.setHeader('Content-Type', 'image/jpeg');
    return res.status(200).send(Buffer.from(arrayBuf));
  } catch (err) {
    console.error('GET /api/photo error:', err);
    return res.redirect(302, '/photo.svg');
  }
};
