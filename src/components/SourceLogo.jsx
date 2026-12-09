import React, { useState, useEffect, memo } from 'react';
import { failedFaviconDomains } from '../utils/sourceBrand';

const SourceLogo = memo(function SourceLogo({ brand, size = 16, className = '' }) {
  const domain = brand?.domain || '';
  const [failed, setFailed] = useState(() => !brand?.faviconUrl || failedFaviconDomains.has(domain));

  useEffect(() => {
    setFailed(!brand?.faviconUrl || failedFaviconDomains.has(domain));
  }, [brand?.faviconUrl, domain]);

  if (domain === 'x.com' || domain === 'twitter.com') {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center rounded-[4px] bg-black text-white ring-1 ring-white/20 select-none ${className}`}
      >
        <svg viewBox="0 0 24 24" className="size-[68%] fill-current" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      </span>
    );
  }

  if (failed || !brand?.faviconUrl) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          backgroundColor: brand?.accent || '#2563eb',
          fontSize: Math.max(8, Math.round(size * 0.48)),
        }}
        className={`inline-flex shrink-0 items-center justify-center rounded-[4px] font-bold tracking-tight text-white select-none ${className}`}
      >
        {brand?.monogram || 'W'}
      </span>
    );
  }

  return (
    <img
      src={brand.faviconUrl}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (domain) failedFaviconDomains.add(domain);
        setFailed(true);
      }}
      onLoad={(e) => {
        // Google favicon returns a tiny 16x16 generic globe when unknown; still valid,
        // only reject 0px broken loads.
        if (e.currentTarget.naturalWidth === 0) {
          if (domain) failedFaviconDomains.add(domain);
          setFailed(true);
        }
      }}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-[4px] bg-white/[0.08] object-contain ${className}`}
    />
  );
});

export default SourceLogo;
