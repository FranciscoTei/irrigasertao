const STATE_KEY = 'irrigasertao:state';
const LATEST_PHOTO_KEY = 'irrigasertao:photo:latest';
const PHOTO_KEY_PREFIX = 'irrigasertao:photo:';

// Auto-detecta as variaveis de ambiente do Upstash Redis na Vercel (qualquer prefixo!)
function getRedisConfig() {
  const candidates = [
    ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
    ['KV_REST_API_URL', 'KV_REST_API_TOKEN'],
    ['STORAGE_REST_API_URL', 'STORAGE_REST_API_TOKEN'],
    ['REDIS_REST_API_URL', 'REDIS_REST_API_TOKEN']
  ];

  for (const [urlKey, tokenKey] of candidates) {
    if (process.env[urlKey] && process.env[tokenKey]) {
      return { url: process.env[urlKey], token: process.env[tokenKey] };
    }
  }

  // Fallback generico: procura qualquer par *_REST_API_URL + *_REST_API_TOKEN ou *_REDIS_REST_URL + *_REDIS_REST_TOKEN
  for (const key of Object.keys(process.env)) {
    if (key.endsWith('_REST_API_URL')) {
      const tokenKey = key.replace(/_URL$/, '_TOKEN');
      if (process.env[tokenKey]) {
        return { url: process.env[key], token: process.env[tokenKey] };
      }
    }
    if (key.endsWith('_REDIS_REST_URL')) {
      const tokenKey = key.replace(/_URL$/, '_TOKEN');
      if (process.env[tokenKey]) {
        return { url: process.env[key], token: process.env[tokenKey] };
      }
    }
  }
  return null;
}

function hasStore() {
  return Boolean(getRedisConfig());
}

async function redisCmd(commandArray) {
  const cfg = getRedisConfig();
  if (!cfg) {
    throw new Error('Upstash Redis nao configurado na Vercel');
  }
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commandArray)
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error || `Redis HTTP ${res.status}`);
  }
  return data.result;
}

async function readState() {
  if (!hasStore()) return null;
  try {
    const raw = await redisCmd(['GET', STATE_KEY]);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err) {
    console.error('readState error:', err);
    return null;
  }
}

async function writeState(state) {
  return await redisCmd(['SET', STATE_KEY, JSON.stringify(state)]);
}

async function savePhotoBase64(key, base64Str) {
  return await redisCmd(['SET', key, base64Str]);
}

async function readPhotoBase64(key) {
  return await redisCmd(['GET', key]);
}

async function deleteKey(key) {
  return await redisCmd(['DEL', key]);
}

module.exports = {
  STATE_KEY,
  LATEST_PHOTO_KEY,
  PHOTO_KEY_PREFIX,
  hasStore,
  readState,
  writeState,
  savePhotoBase64,
  readPhotoBase64,
  deleteKey
};
