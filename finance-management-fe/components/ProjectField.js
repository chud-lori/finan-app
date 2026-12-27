import { splitProjects } from '@/lib/projects';

/** Which project one entry belongs to. Renders nothing for someone with no projects.
 *  `stacked` fits a table cell: it takes the width the column already has and never widens it. */
export default function ProjectField({ projects, failed, onRetry, value, onChange, stacked = false }) {
  const { open, closed } = splitProjects(projects);
  const listed = !value || projects?.some(p => p.id === value);
  const option = (p) => <option key={p.id} value={p.id}>{p.name}</option>;
  const width = stacked ? 'w-0 min-w-full' : '';
  return (
    <>
      {projects && (projects.length > 0 || value) && (
        <label className={`flex text-xs font-normal text-gray-700 ${stacked ? 'flex-col gap-0.5' : 'items-center gap-2'} ${width}`}>
          Project
          <select value={value} onChange={e => onChange(e.target.value)}
            className={`min-w-0 truncate border border-teal-300 rounded-lg px-2 focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white ${stacked ? 'py-1 max-w-36' : 'flex-1 text-base py-2'}`}>
            <option value="">None</option>
            {!listed && <option value={value}>Project not listed</option>}
            {open.map(option)}
            {closed.length > 0 && <optgroup label="Closed">{closed.map(option)}</optgroup>}
          </select>
        </label>
      )}
      {failed && (
        <p role="alert" className={`text-xs text-gray-700 ${width}`}>
          Could not load your projects.{' '}
          <button type="button" onClick={onRetry} className="py-1 font-semibold text-teal-700 hover:underline">Retry</button>
        </p>
      )}
    </>
  );
}
