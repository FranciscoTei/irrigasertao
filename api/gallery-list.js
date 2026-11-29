const { GALLERY_PREFIX, hasBlobToken, list } = require('./_store');

function formatDateBr(dateInput) {
  try {
    const d = new Date(dateInput);
    return d.toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return 'Recente';
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (!hasBlobToken()) {
    return res.status(200).json({ photos: [] });
  }

  try {
    const { blobs } = await list({ prefix: GALLERY_PREFIX, limit: 20 });
    const sorted = blobs
      .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))
      .slice(0, 12);

    const photos = sorted.map((b) => {
      const filename = b.pathname.split('/').pop();
      return {
        url: b.url,
        filename,
        dateFormatted: formatDateBr(b.uploadedAt)
      };
    });

    return res.status(200).json({ photos });
  } catch (err) {
    console.error('GET /api/gallery-list error:', err);
    return res.status(200).json({ photos: [] });
  }
};
