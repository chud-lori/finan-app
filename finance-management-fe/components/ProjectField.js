import { splitProjects } from '@/lib/projects';

/** Which project one entry belongs to. Renders nothing for someone with no projects. */
export default function ProjectField({ projects, failed, onRetry, value, onChange, className = '' }) {
  if (failed) {
    return (
      <p role="alert" className="text-xs text-gray-700">
        Could not load your projects.{' '}
        <button type="button" onClick={onRetry} className="py-1 font-semibold text-teal-700 hover:underline">Retry</button>
      </p>
    );
  }
  if (!projects?.length) return null;
  const { open, closed } = splitProjects(projects);
  const option = (p) => <option key={p.id} value={p.id}>{p.name}</option>;
  return (
    <label className="flex items-center gap-2 text-xs font-normal text-gray-700">
      Project
      <select value={value} onChange={e => onChange(e.target.value)}
        className={`flex-1 min-w-0 truncate border border-teal-300 rounded-lg px-2 focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white ${className}`}>
        <option value="">None</option>
        {open.map(option)}
        {closed.length > 0 && <optgroup label="Closed">{closed.map(option)}</optgroup>}
      </select>
    </label>
  );
}
