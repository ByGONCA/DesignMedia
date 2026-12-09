/**
 * Local deterministic recommendation engine for related visual resources.
 * Never recommends items solely because they share the same source domain.
 */
export function getRelatedResources(target, pool = [], { limit = 4 } = {}) {
  if (!target || !Array.isArray(pool) || pool.length === 0) return [];

  const targetCat = (target.category || '').toLowerCase();
  const targetSub = (target.subcategory || '').toLowerCase();
  const targetSite = (target.sourceLibrary || target.siteName || '').toLowerCase();
  const targetTags = new Set(
    (target.tags || []).map((t) => String(t).toLowerCase()).filter((t) => t && t !== targetSite)
  );
  const targetRatio =
    target.dimensions?.width > 0 && target.dimensions?.height > 0
      ? target.dimensions.width / target.dimensions.height
      : 0;

  const scored = [];
  for (const cand of pool) {
    if (!cand || cand.id === target.id) continue;
    if (cand.mediaUrl && target.mediaUrl && cand.mediaUrl === target.mediaUrl) continue;
    if (!cand.mediaUrl) continue;

    let contentScore = 0;
    const candCat = (cand.category || '').toLowerCase();
    const candSub = (cand.subcategory || '').toLowerCase();

    if (targetSub && candSub && targetSub === candSub) contentScore += 5;
    if (targetCat && candCat && targetCat === candCat) contentScore += 3;

    let tagHits = 0;
    for (const t of cand.tags || []) {
      const low = String(t).toLowerCase();
      if (targetTags.has(low)) {
        tagHits += 1;
        if (tagHits >= 3) break;
      }
    }
    contentScore += tagHits * 2;

    if (target.mediaType && cand.mediaType === target.mediaType) {
      contentScore += 1;
    }

    if (targetRatio > 0 && cand.dimensions?.width > 0 && cand.dimensions?.height > 0) {
      const candRatio = cand.dimensions.width / cand.dimensions.height;
      if (Math.abs(targetRatio - candRatio) <= 0.25) contentScore += 2;
    }

    // Require meaningful content similarity before adding source-library bonus
    if (contentScore < 3) continue;

    let totalScore = contentScore;
    const candSite = (cand.sourceLibrary || cand.siteName || '').toLowerCase();
    if (targetSite && candSite && targetSite === candSite) {
      totalScore += 1;
    }

    if (totalScore >= 4) {
      scored.push({ item: cand, score: totalScore });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}
