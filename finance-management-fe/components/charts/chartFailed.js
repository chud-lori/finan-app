function ChartFailed({ height }) {
  return (
    <div style={{ height }} className="flex items-center justify-center rounded-lg bg-gray-100 dark:bg-slate-800 px-4 text-center">
      <p className="text-sm text-gray-500 dark:text-slate-400">This chart could not load. Reload the page to try again.</p>
    </div>
  );
}

/** Stands in for a chart whose file did not download, so the rest of the page stays up. */
export const chartFailed = (err) => {
  console.error('[chart]', err);
  return { default: ChartFailed };
};
