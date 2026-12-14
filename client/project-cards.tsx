import type { SavedProject } from './project-library.js';

const savedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const swatches = ['lavender', 'teal', 'slate', 'blue'] as const;

export function ProjectCards({
  projects,
  busy,
  open,
}: {
  projects: readonly SavedProject[];
  busy: boolean;
  open: (id: string) => void;
}) {
  return (
    <ul className="project-cards">
      {projects.map(({ projectId, title, savedAt }) => {
        const color = [...projectId].reduce((sum, char) => sum + char.codePointAt(0)!, 0);
        return (
          <li key={projectId}>
            <button
              type="button"
              className="project-card"
              disabled={busy}
              onClick={() => open(projectId)}
            >
              <span
                className="project-art"
                data-color={swatches[color % swatches.length]}
                aria-hidden="true"
              >
                <span />
                <span />
                <span />
                <span />
                <span />
              </span>
              <strong>{title}</strong>
              <time dateTime={new Date(savedAt).toISOString()}>{savedDate.format(savedAt)}</time>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
