import gsap from 'gsap';

export function prefersReducedMotion() {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage?.getItem('designmedia_reduce_motion') === '1';
  } catch {
    return false;
  }
}

/**
 * Interruptible Sidebar width + label fade animation.
 * Always animates from the current rendered width (never jumps/restarts on rapid clicks).
 */
export function animateSidebar(asideEl, labelsSelector, collapsed, isInitial = false) {
  if (!asideEl) return;
  const targetWidth = collapsed ? 52 : 216;
  const labels = labelsSelector ? asideEl.querySelectorAll(labelsSelector) : [];

  if (isInitial || prefersReducedMotion()) {
    gsap.set(asideEl, { width: targetWidth });
    if (labels.length > 0) {
      gsap.set(labels, { opacity: collapsed ? 0 : 1, x: collapsed ? -6 : 0 });
    }
    return;
  }

  gsap.to(asideEl, {
    width: targetWidth,
    duration: 0.28,
    ease: 'power3.out',
    overwrite: 'auto',
  });

  if (labels.length > 0) {
    if (collapsed) {
      gsap.to(labels, {
        opacity: 0,
        x: -8,
        duration: 0.14,
        ease: 'power2.in',
        overwrite: 'auto',
      });
    } else {
      gsap.fromTo(
        labels,
        { opacity: 0, x: -8 },
        {
          opacity: 1,
          x: 0,
          duration: 0.22,
          delay: 0.05,
          ease: 'power2.out',
          overwrite: 'auto',
        }
      );
    }
  }
}

/**
 * Crisp dropdown / context-menu entrance animation.
 */
export function animateDropdownIn(el, { y = -6 } = {}) {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(
    el,
    { opacity: 0, y, scale: 0.96, transformOrigin: 'top center' },
    {
      opacity: 1,
      y: 0,
      scale: 1,
      duration: 0.18,
      ease: 'power2.out',
      overwrite: 'auto',
      clearProps: 'transform',
    }
  );
}

/**
 * Modal entrance animation (backdrop + panel).
 */
export function animateModalIn(backdropEl, panelEl) {
  if (prefersReducedMotion()) return;
  if (backdropEl) {
    gsap.fromTo(
      backdropEl,
      { opacity: 0 },
      { opacity: 1, duration: 0.2, ease: 'power2.out', overwrite: 'auto' }
    );
  }
  if (panelEl) {
    gsap.fromTo(
      panelEl,
      { opacity: 0, y: 14, scale: 0.96 },
      {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 0.24,
        ease: 'power3.out',
        overwrite: 'auto',
        clearProps: 'transform',
      }
    );
  }
}

/**
 * Fast, non-blocking modal exit (sets pointer-events: none immediately per interrupt-ui).
 */
export function animateModalOut(backdropEl, panelEl, onDone) {
  if (backdropEl) backdropEl.style.pointerEvents = 'none';
  if (prefersReducedMotion() || (!backdropEl && !panelEl)) {
    onDone?.();
    return null;
  }
  const tl = gsap.timeline({ onComplete: () => onDone?.() });
  if (panelEl) {
    tl.to(panelEl, { opacity: 0, y: 8, scale: 0.97, duration: 0.14, ease: 'power2.in', overwrite: 'auto' }, 0);
  }
  if (backdropEl) {
    tl.to(backdropEl, { opacity: 0, duration: 0.14, ease: 'power2.in', overwrite: 'auto' }, 0);
  }
  return tl;
}

/**
 * Slide-in panel animation (e.g. AskLibraryPanel from right, Categories from left).
 */
export function animateSlidePanelIn(el, fromX = 24) {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(
    el,
    { opacity: 0, x: fromX },
    {
      opacity: 1,
      x: 0,
      duration: 0.24,
      ease: 'power3.out',
      overwrite: 'auto',
      clearProps: 'transform',
    }
  );
}

/**
 * Toast entrance animation (springy slide up).
 */
export function animateToastIn(el) {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(
    el,
    { opacity: 0, y: 14, scale: 0.95 },
    {
      opacity: 1,
      y: 0,
      scale: 1,
      duration: 0.24,
      ease: 'back.out(1.4)',
      overwrite: 'auto',
      clearProps: 'transform',
    }
  );
}

/**
 * Subtle view / category change entrance.
 */
export function animateViewEnter(el) {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(
    el,
    { opacity: 0, y: 10 },
    {
      opacity: 1,
      y: 0,
      duration: 0.22,
      ease: 'power2.out',
      overwrite: 'auto',
      clearProps: 'transform',
    }
  );
}

/**
 * Directional scroll reveal for masonry cards entering viewport while scrolling down or up.
 * Keeps offsets subtle (18px) and stagger tight (0.025s, capped) for locked 60fps performance.
 */
export function animateScrollCards(cardEls, direction = 'down') {
  if (!cardEls || cardEls.length === 0 || prefersReducedMotion()) return;
  const fromY = direction === 'up' ? -18 : 18;
  const batch = cardEls.slice(0, 12);
  gsap.fromTo(
    batch,
    { opacity: 0, y: fromY, scale: 0.985 },
    {
      opacity: 1,
      y: 0,
      scale: 1,
      duration: 0.34,
      stagger: 0.025,
      ease: 'power2.out',
      overwrite: 'auto',
      clearProps: 'transform,opacity',
    }
  );
}

export { gsap };
