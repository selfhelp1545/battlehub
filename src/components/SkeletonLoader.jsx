// SkeletonLoader.jsx - Shimmer skeleton components for BATTLEHUB

export function ProfileSkeleton() {
  return (
    <div className="space-y-4 p-4 max-w-xl mx-auto">
      {/* Banner + Avatar */}
      <div className="rounded-2xl overflow-hidden bg-zinc-950/90 border border-white/[0.08] p-4 space-y-4">
        <div className="h-24 w-full rounded-xl bh-shimmer" />
        <div className="flex items-center gap-4">
          <div className="rounded-full h-16 w-16 bh-shimmer shrink-0" />
          <div className="space-y-2.5 flex-1">
            <div className="h-4 rounded-md w-2/3 bh-shimmer" />
            <div className="h-3 rounded-md w-1/2 bh-shimmer" />
          </div>
        </div>
      </div>
      {/* Quick Connect Row */}
      <div className="grid grid-cols-5 gap-3 py-1">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex flex-col items-center gap-2">
            <div className="w-14 h-14 rounded-full bh-shimmer" />
            <div className="w-10 h-2.5 rounded bh-shimmer" />
          </div>
        ))}
      </div>
      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl h-16 bh-shimmer border border-white/[0.08]" />
        ))}
      </div>
      {/* Activity rows */}
      <div className="space-y-2.5 pt-2">
        <div className="h-14 rounded-xl w-full bh-shimmer" />
        <div className="h-14 rounded-xl w-full bh-shimmer" />
      </div>
    </div>
  );
}

export function CommunityFeedSkeleton({ count = 3 }) {
  return (
    <div className="divide-y divide-white/[0.08]">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="px-3 sm:px-4 py-4"
        >
          <div className="flex items-center gap-3 mb-3.5">
            <div className="w-10 h-10 rounded-full bh-shimmer shrink-0" />
            <div className="flex flex-col gap-2 flex-1">
              <div className="w-32 h-3.5 rounded-md bh-shimmer" />
              <div className="w-20 h-2.5 rounded-md bh-shimmer" />
            </div>
          </div>
          <div className="space-y-2 mb-3.5">
            <div className="w-full h-3.5 rounded-md bh-shimmer" />
            <div className="w-5/6 h-3.5 rounded-md bh-shimmer" />
            <div className="w-4/6 h-3.5 rounded-md bh-shimmer" />
          </div>
          {idx !== 1 && <div className="w-full h-40 rounded-xl bh-shimmer mb-3" />}
          {idx === 1 && (
            <div className="space-y-2 mb-3">
              <div className="w-full h-9 rounded-md bh-shimmer" />
              <div className="w-full h-9 rounded-md bh-shimmer" />
            </div>
          )}
          <div className="flex justify-between items-center pt-1">
            <div className="flex gap-4">
              <div className="w-12 h-6 rounded-md bh-shimmer" />
              <div className="w-12 h-6 rounded-md bh-shimmer" />
            </div>
            <div className="w-16 h-6 rounded-md bh-shimmer" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TournamentSkeleton() {
  return (
    <div className="space-y-3 p-4">
      <div className="h-40 rounded-2xl w-full bh-shimmer border border-white/[0.08]" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="bg-zinc-950/90 border border-white/[0.08] rounded-2xl overflow-hidden flex flex-col">
            <div className="h-28 w-full bh-shimmer" />
            <div className="p-2.5 space-y-2">
              <div className="h-4 w-3/4 rounded bh-shimmer" />
              <div className="h-3 w-1/2 rounded bh-shimmer" />
              <div className="h-5 w-16 rounded bh-shimmer ml-auto" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="p-4 bg-zinc-950/90 border border-white/[0.08] rounded-2xl space-y-3">
      <div className="h-4 rounded w-3/4 bh-shimmer" />
      <div className="h-3 rounded w-full bh-shimmer" />
      <div className="h-3 rounded w-5/6 bh-shimmer" />
    </div>
  );
}

export default ProfileSkeleton;
