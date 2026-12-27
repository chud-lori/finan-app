/** Stands in for data that did not arrive, so a failure never reads as "nothing here". */
export default function LoadFailed({ what = 'your data', onRetry }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-8 px-4 text-center">
      <p className="text-sm text-gray-700">Could not load {what}.</p>
      <button
        type="button"
        onClick={onRetry}
        className="px-4 py-2.5 text-sm font-semibold rounded-xl border border-gray-300 text-gray-700 hover:bg-gray-50"
      >
        Retry
      </button>
    </div>
  );
}
