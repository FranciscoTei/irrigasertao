const {
  LATEST_PHOTO_KEY,
  PHOTO_KEY_PREFIX,
  hasStore,
  readPhotoBase64
} = require('./_store');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (!hasStore()) {
    return res.redirect(302, '/photo.svg');
  }

  try {
    const id = req.query && req.query.id ? String(req.query.id).replace(/[^0-9]/g, '') : '';
    const key = id ? `${PHOTO_KEY_PREFIX}${id}` : LATEST_PHOTO_KEY;
    const base64Img = await readPhotoBase64(key);

    if (!base64Img) {
      return res.redirect(302, '/photo.svg');
    }

    const buf = Buffer.from(base64Img, 'base64');
    res.setHeader('Content-Type', 'image/jpeg');
    return res.status(200).send(buf);
  } catch (err) {
    console.error('GET /api/photo error:', err);
    return res.redirect(302, '/photo.svg');
  }
};
