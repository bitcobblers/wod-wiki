/**
 * ShortcutBadge.tsx
 *
 * Keyboard shortcut indicator used in command-palette list items.
 * Renders one <kbd> token per shortcut key, normalising common modifier
 * names to their OS symbols (⌘ ⇧ ⌥).
 */

export interface ShortcutBadgeProps {
  tokens: string[];
  delimiter?: string;
}

function renderToken(token: string): string {
  return token === 'meta' ? '⌘' : token === 'shift' ? '⇧' : token === 'alt' ? '⌥' : token;
}

export function ShortcutBadge({ tokens, delimiter }: ShortcutBadgeProps) {
  return (
    <span className="flex items-center gap-0.5 ml-auto shrink-0">
      {tokens.map((token, i) => (
        <span key={`shortcut-${i}-${token}`} className="contents">
          {i > 0 && delimiter ? (
            <span
              aria-hidden="true"
              className="px-0.5 text-[10px] font-mono text-muted-foreground"
            >
              {delimiter}
            </span>
          ) : null}
          <kbd
            className="inline-flex items-center rounded border border-border bg-muted px-1 py-0.5 text-[10px] font-mono text-foreground"
          >
            {renderToken(token)}
          </kbd>
        </span>
      ))}
    </span>
  );
}

