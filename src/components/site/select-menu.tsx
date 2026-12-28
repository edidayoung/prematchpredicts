import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * The site's own dropdown, in place of the browser's. A button shows the choice; the list fades in
 * under it with the chosen option ticked in green. Arrow keys move, Enter picks, Escape or a click
 * outside closes it. Given an icon, phones show just the icon.
 */
export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  label,
  icon,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (next: T) => void;
  label: string;
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const chosen = Math.max(
    0,
    options.findIndex(([id]) => id === value),
  );
  const [focus, setFocus] = useState(chosen);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  // A click anywhere outside closes it
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function show() {
    setFocus(chosen);
    setOpen(true);
  }

  function pick(index: number) {
    const option = options[index];
    if (option) onChange(option[0]);
    setOpen(false);
    button.current?.focus();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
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
      setFocus((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocus((i) => Math.max(0, i - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setFocus(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setFocus(options.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(focus);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className={icon ? "sm with-icon" : "sm"} ref={root} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className={open ? "sm-button open" : "sm-button"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`${label}: ${options[chosen]?.[1] ?? ""}`}
        onClick={() => (open ? setOpen(false) : show())}
      >
        {icon && (
          <span className="sm-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <span className="sm-text">{options[chosen]?.[1]}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <ul
          id={listId}
          className="sm-list"
          role="listbox"
          aria-label={label}
          aria-activedescendant={`${listId}-${focus}`}
        >
          {options.map(([id, text], i) => (
            <li
              key={id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={id === value}
              className={[i === focus ? "focus" : "", id === value ? "chosen" : ""]
                .filter(Boolean)
                .join(" ")}
              onMouseEnter={() => setFocus(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              <span>{text}</span>
              {id === value && <Check size={14} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
