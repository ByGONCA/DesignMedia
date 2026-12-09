const fs = require('fs');
const path = require('path');
const { DATA_DIR, UPLOADS_DIR, readDb } = require('./store');

const DISCOVER_CACHE_PATH = path.join(DATA_DIR, 'discover-cache.json');

function extractUploadFilename(mediaUrl) {
  if (!mediaUrl || typeof mediaUrl !== 'string') return '';
  if (mediaUrl.startsWith('/uploads/')) {
    return path.basename(mediaUrl.slice('/uploads/'.length).split('?')[0]);
  }
  return '';
}

function auditStorageConsistency() {
  const db = readDb();
  const vaultItems = Array.isArray(db?.items) ? db.items : [];

  let discoverItems = [];
  try {
    if (fs.existsSync(DISCOVER_CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DISCOVER_CACHE_PATH, 'utf8'));
      if (Array.isArray(parsed?.items)) discoverItems = parsed.items;
    }
  } catch {
    // ignore
  }

  const referencedByVault = new Set();
  const missingVaultFiles = [];

  for (const it of vaultItems) {
    const fn = it.localFile || extractUploadFilename(it.mediaUrl);
    if (fn) {
      referencedByVault.add(fn);
      if (!fs.existsSync(path.join(UPLOADS_DIR, fn))) {
        missingVaultFiles.push({ id: it.id, title: it.title, file: fn });
      }
    }
  }

  const referencedByDiscover = new Set();
  const staleCacheEntries = [];
  for (const it of discoverItems) {
    const fn = it.localFile || extractUploadFilename(it.mediaUrl);
    if (fn) {
      referencedByDiscover.add(fn);
      if (!fs.existsSync(path.join(UPLOADS_DIR, fn))) {
        staleCacheEntries.push({ id: it.id, title: it.title, file: fn });
      }
    }
  }

  const uploadFiles = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : [];
  let totalBytes = 0;
  let orphanedBytes = 0;
  const orphanedFiles = [];

  for (const f of uploadFiles) {
    const full = path.join(UPLOADS_DIR, f);
    let size = 0;
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      size = st.size;
    } catch {
      continue;
    }
    totalBytes += size;
    if (!referencedByVault.has(f) && !referencedByDiscover.has(f)) {
      orphanedBytes += size;
      orphanedFiles.push({ file: f, size });
    }
  }

  return {
    uploadsCount: uploadFiles.length,
    uploadsBytes: totalBytes,
    vaultItemsCount: vaultItems.length,
    discoverCacheCount: discoverItems.length,
    missingVaultFiles,
    staleCacheEntriesCount: staleCacheEntries.length,
    orphanedCount: orphanedFiles.length,
    orphanedBytes,
    orphanedFiles: orphanedFiles.slice(0, 100),
  };
}

function cleanupOrphanedUploads({ confirm = false } = {}) {
  if (confirm !== true) {
    return { ok: false, error: 'Explicit confirmation required (confirm: true)', deletedCount: 0, reclaimedBytes: 0 };
  }
  const audit = auditStorageConsistency();
  const uploadsRoot = path.resolve(UPLOADS_DIR);
  const db = readDb();
  const vaultFiles = new Set(
    (db?.items || []).map((it) => it.localFile || extractUploadFilename(it.mediaUrl)).filter(Boolean)
  );

  // Re-read full directory to delete all confirmed orphans safely
  const allFiles = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : [];
  let discoverFiles = new Set();
  try {
    if (fs.existsSync(DISCOVER_CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DISCOVER_CACHE_PATH, 'utf8'));
      discoverFiles = new Set(
        (parsed?.items || []).map((it) => it.localFile || extractUploadFilename(it.mediaUrl)).filter(Boolean)
      );
    }
  } catch {
    // ignore
  }

  let deletedCount = 0;
  let reclaimedBytes = 0;
  for (const f of allFiles) {
    if (vaultFiles.has(f) || discoverFiles.has(f)) continue;
    const resolved = path.resolve(uploadsRoot, f);
    if (!resolved.startsWith(uploadsRoot + path.sep)) continue;
    try {
      const st = fs.statSync(resolved);
      if (!st.isFile()) continue;
      fs.unlinkSync(resolved);
      deletedCount += 1;
      reclaimedBytes += st.size;
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    deletedCount,
    reclaimedBytes,
    previousOrphanedCount: audit.orphanedCount,
  };
}

module.exports = {
  auditStorageConsistency,
  cleanupOrphanedUploads,
};
