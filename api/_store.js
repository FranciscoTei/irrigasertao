const { put, del } = require('@vercel/blob');

const STATE_PATH = 'irrigasertao/state.json';
const LATEST_PHOTO_PATH = 'irrigasertao/latest.jpg';
const GALLERY_PREFIX = 'irrigasertao/gallery/';

function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

// Deriva a URL publica direta do Blob sem precisar chamar list() (economiza 100% das Advanced Ops de leitura!)
function getDirectBlobUrl(pathname) {
  const token = process.env.BLOB_READ_WRITE_TOKEN || '';
  const match = token.match(/^vercel_blob_rw_([a-zA-Z0-9]+)_/);
  if (!match) return null;
  const storeId = match[1].toLowerCase();
  return `https://${storeId}.public.blob.vercel-storage.com/${pathname}`;
}

async function readState() {
  if (!hasBlobToken()) return null;
  const url = getDirectBlobUrl(STATE_PATH);
  if (!url) return null;
  try {
    const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' });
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
  getDirectBlobUrl,
  readState,
  writeState,
  put,
  del
};
