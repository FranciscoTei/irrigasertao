const {
  LATEST_PHOTO_PATH,
  GALLERY_PREFIX,
  hasBlobToken,
  readState,
  writeState,
  put,
  del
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
  if (!hasBlobToken()) {
    return res.status(503).json({ error: 'BLOB_READ_WRITE_TOKEN nao configurado na Vercel' });
  }

  try {
    const buffer = await readRawBody(req);
    if (!buffer || buffer.length < 100) {
      return res.status(400).json({ error: 'Imagem JPEG invalida ou vazia' });
    }

    const now = new Date();
    const ts = now.getTime();
    const prev = (await readState()) || {};

    // 1. Salva a foto mais recente
    const latestBlob = await put(LATEST_PHOTO_PATH, buffer, {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'image/jpeg',
      cacheControlMaxAge: 0
    });

    // 2. Salva tambem no album (historico) e mantem lista das ultimas 12 no proprio state.json (sem list()!)
    const filename = `foto_${ts}.jpg`;
    const galleryBlob = await put(`${GALLERY_PREFIX}${filename}`, buffer, {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'image/jpeg'
    });

    const prevGallery = Array.isArray(prev.gallery) ? prev.gallery : [];
    const newEntry = {
      url: galleryBlob.url,
      filename,
      dateFormatted: formatDateBr(now)
    };
    const nextGallery = [newEntry, ...prevGallery];
    if (nextGallery.length > 12) {
      const removed = nextGallery.splice(12);
      try {
        await del(removed.map((item) => item.url));
      } catch (cleanupErr) {
        console.warn('Gallery cleanup warning:', cleanupErr.message);
      }
    }

    // 3. Atualiza o estado JSON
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
      photo_url: latestBlob.url,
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
      photo_url: latestBlob.url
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
