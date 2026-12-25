import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface SelectMenuItem {
  value: string;
  label: string;
  color?: string;
  description?: string;
}

interface SelectMenuProps {
  label: string;
  value: string;
  items: SelectMenuItem[];
  onSelect: (value: string) => void;
  trigger: React.ReactNode;
  triggerClassName?: string;
  title?: string;
  ariaLabel?: string;
  disabled?: boolean;
  menuWidth?: number;
}

const SelectMenu: React.FC<SelectMenuProps> = ({
  label,
  value,
  items,
  onSelect,
  trigger,
  triggerClassName = '',
  title,
  ariaLabel,
  disabled = false,
  menuWidth,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updateMenuPosition = useCallback(() => {
    const button = triggerRef.current;
    if (!button) {
      return;
    }

    const rect = button.getBoundingClientRect();
    const width = Math.max(rect.width + 48, menuWidth ?? 176);
    setMenuStyle({
      top: rect.bottom + 8,
      left: Math.max(12, rect.right - width),
      width,
    });
  }, [menuWidth]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    updateMenuPosition();

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }

      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }

      setIsOpen(false);
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    window.addEventListener('keydown', handleEscape);

    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen, updateMenuPosition]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        title={title}
        aria-label={ariaLabel ?? title}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          if (disabled) {
            return;
          }
          if (!isOpen) {
            updateMenuPosition();
          }
          setIsOpen((open) => !open);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        className={`nodrag nopan ${triggerClassName}`}
      >
        {trigger}
      </button>
      {isOpen &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            className="rounded-2xl border border-slate-200/90 bg-white/95 p-2 shadow-2xl backdrop-blur-md"
            style={{
              position: 'fixed',
              top: menuStyle.top,
              left: menuStyle.left,
              width: menuStyle.width,
              zIndex: 80,
            }}
          >
            <p className="px-2 pb-1 text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</p>
            <div className="space-y-1">
              {items.map((item) => {
                const isCurrent = item.value === value;

                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      if (!isCurrent) {
                        onSelect(item.value);
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors ${isCurrent ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-50'}`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color ?? '#cbd5e1' }} />
                      <span className="truncate">
                        {item.label}
                        {item.description && (
                          <span className={`block text-[10px] font-medium ${isCurrent ? 'text-white/70' : 'text-slate-400'}`}>
                            {item.description}
                          </span>
                        )}
                      </span>
                    </span>
                    {isCurrent && <span className="text-[10px] font-black uppercase tracking-wide">Current</span>}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export default SelectMenu;
