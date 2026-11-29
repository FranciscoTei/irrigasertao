const { put, list, del } = require('@vercel/blob');

const STATE_PATH = 'irrigasertao/state.json';
const LATEST_PHOTO_PATH = 'irrigasertao/latest.jpg';
const GALLERY_PREFIX = 'irrigasertao/gallery/';

function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

async function readState() {
  if (!hasBlobToken()) return null;
  try {
    const { blobs } = await list({ prefix: STATE_PATH, limit: 5 });
    const match = blobs.find((b) => b.pathname === STATE_PATH);
    if (!match) return null;
    const res = await fetch(`${match.url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.error('readState error:', err);
    return null;
  }
}

async function writeState(state) {
  if (!hasBlobToken()) {
    throw new Error('BLOB_READ_WRITE_TOKEN nao configurado na Vercel');
  }
  return await put(STATE_PATH, JSON.stringify(state), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 0
  });
}

module.exports = {
  STATE_PATH,
  LATEST_PHOTO_PATH,
  GALLERY_PREFIX,
  hasBlobToken,
  readState,
  writeState,
  put,
  list,
  del
};
