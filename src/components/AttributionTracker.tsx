'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { recordPageView } from '@/lib/attribution';

/** Records each page view for booking attribution (see src/lib/attribution.ts). Renders nothing. */
export default function AttributionTracker() {
  const pathname = usePathname();
  useEffect(() => {
    recordPageView(pathname, window.location.search);
  }, [pathname]);
  return null;
}
