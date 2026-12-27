'use client';
import { useSelectedLayoutSegment } from 'next/navigation';

export default function PageTransition({ children }) {
  // The segment under the layout this sits in. The full path would remount the signed-in layout on every page.
  const segment = useSelectedLayoutSegment();
  return (
    <div key={segment} className="page-enter flex-1">
      {children}
    </div>
  );
}
