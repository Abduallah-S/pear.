import { Ellipsis } from 'lucide-react';
import type { ReactNode } from 'react';

export function ActionMenu({
  label,
  group,
  children,
}: {
  label: string;
  group?: string;
  children: ReactNode;
}) {
  return (
    <details
      className="context-menu"
      name={group}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}
    >
      <summary aria-label={label}>
        <Ellipsis size={19} aria-hidden="true" />
      </summary>
      <div
        className="context-menu-panel"
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('button')
          ) {
            const menu = event.currentTarget.closest('details');
            if (menu) {
              menu.open = false;
              menu.querySelector('summary')?.focus();
            }
          }
        }}
      >
        {children}
      </div>
    </details>
  );
}
