export default function GlobalLoading() {
  return (
    <div className="space-y-4 p-2">
      <div className="h-8 w-56 animate-pulse rounded-lg bg-[var(--bg-surface)]" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
    </div>
  );
}
