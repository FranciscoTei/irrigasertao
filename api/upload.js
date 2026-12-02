const {
  LATEST_PHOTO_KEY,
  PHOTO_KEY_PREFIX,
  hasStore,
  readState,
  writeState,
  savePhotoBase64,
  deleteKey
} = require('./_store');

async function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function formatDateBr(dateObj) {
  try {
    return dateObj.toLocaleString('pt-BR', {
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

const handler = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Use POST' });
  }
  if (!hasStore()) {
    return res.status(503).json({ error: 'Upstash Redis nao configurado na Vercel' });
  }

  try {
    const buffer = await readRawBody(req);
    if (!buffer || buffer.length < 100) {
      return res.status(400).json({ error: 'Imagem JPEG invalida ou vazia' });
    }

    const now = new Date();
    const ts = now.getTime();
    const base64Img = buffer.toString('base64');
    const prev = (await readState()) || {};

    // 1. Salva a foto mais recente + copia no album (mantem ultimas 8 fotos no Redis)
    const photoId = String(ts);
    await savePhotoBase64(LATEST_PHOTO_KEY, base64Img);
    await savePhotoBase64(`${PHOTO_KEY_PREFIX}${photoId}`, base64Img);

    const prevGallery = Array.isArray(prev.gallery) ? prev.gallery : [];
    const newEntry = {
      id: photoId,
      url: `/api/photo?id=${photoId}`,
      filename: `foto_${photoId}.jpg`,
      dateFormatted: formatDateBr(now)
    };
    const nextGallery = [newEntry, ...prevGallery];
    if (nextGallery.length > 8) {
      const removed = nextGallery.splice(8);
      for (const item of removed) {
        if (item.id) {
          try {
            await deleteKey(`${PHOTO_KEY_PREFIX}${item.id}`);
          } catch {}
        }
      }
    }

    // 2. Atualiza o estado JSON
    const q = req.query || {};
    const photoCount = Number(q.photo_count ?? (Number(prev.photo_count || 0) + 1));

    const nextState = {
      ...prev,
      soil_moisture: q.soil_moisture !== undefined ? Number(q.soil_moisture) : Number(prev.soil_moisture || 0),
      soil_analog: q.soil_analog !== undefined ? (q.soil_analog === '1' || q.soil_analog === 'true') : Boolean(prev.soil_analog),
      soil_dry: q.soil_dry !== undefined ? (q.soil_dry === '1' || q.soil_dry === 'true') : Boolean(prev.soil_dry),
      watering: q.watering !== undefined ? (q.watering === '1' || q.watering === 'true') : Boolean(prev.watering),
      water_used_ml: q.water_used_ml !== undefined ? Number(q.water_used_ml) : Number(prev.water_used_ml || 0),
      photo_count: photoCount,
      has_photo: true,
      gallery: nextGallery,
      last_updated: now.toISOString(),
      last_seen_ms: ts,
      trigger_photo: false
    };

    await writeState(nextState);

    return res.status(200).json({
      ok: true,
      bytes: buffer.length,
      photo_count: photoCount,
      photo_url: '/photo.jpg'
    });
  } catch (err) {
    console.error('POST /api/upload error:', err);
    return res.status(500).json({ error: err.message });
  }
};

handler.config = {
  api: {
    bodyParser: false
  }
};

module.exports = handler;
