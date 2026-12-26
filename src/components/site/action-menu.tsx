import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type MenuItem = { id: string; text: string; note?: string; onSelect: () => void };

/**
 * A button that opens a short list of actions, such as downloads. It looks like the site's own
 * dropdown (SelectMenu) but nothing stays chosen: picking an item runs it and closes the list.
 * Arrow keys move, Enter picks, Escape or a click outside closes it.
 */
export function ActionMenu({
  label,
  items,
  className,
  tip,
  children,
}: {
  label: string;
  items: readonly MenuItem[];
  className?: string;
  tip?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function show() {
    setFocus(0);
    setOpen(true);
  }

  function pick(index: number) {
    setOpen(false);
    button.current?.focus();
    items[index]?.onSelect();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocus((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocus((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(focus);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="sm" ref={root} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className={`am-button${open ? " open" : ""}${className ? ` ${className}` : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        data-tip={open ? undefined : tip}
        onClick={() => (open ? setOpen(false) : show())}
      >
        {children}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <ul id={listId} className="sm-list am-list" role="menu" aria-label={label}>
          {items.map((item, i) => (
            <li
              key={item.id}
              role="menuitem"
              tabIndex={-1}
              className={i === focus ? "focus" : undefined}
              onMouseEnter={() => setFocus(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              <span>{item.text}</span>
              {item.note && <small>{item.note}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
