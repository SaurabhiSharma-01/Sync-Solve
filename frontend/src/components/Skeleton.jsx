import React from "react";

export function SkeletonCard({ rows = 3 }) {
  return (
    <div className="case-card p-6 animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="h-5 w-1/3 rounded bg-[#E9E1D2] mb-4" />
      <div className="space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-4 rounded bg-[#EFE8DA]" style={{ width: `${92 - i * 12}%` }} />
        ))}
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-5">
      <SkeletonCard rows={2} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SkeletonCard rows={1} />
        <SkeletonCard rows={1} />
        <SkeletonCard rows={1} />
        <SkeletonCard rows={1} />
      </div>
      <SkeletonCard rows={4} />
    </div>
  );
}
