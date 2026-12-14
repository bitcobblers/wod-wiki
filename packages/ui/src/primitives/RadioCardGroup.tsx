import * as React from 'react';
import { cn } from '../utils/cn';

export interface RadioCardOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  testId?: string;
  disabled?: boolean;
}

export interface RadioCardOptionRenderState {
  selected: boolean;
  disabled: boolean;
}

export interface RadioCardGroupProps<
  T extends string = string,
  TOption extends RadioCardOption<T> = RadioCardOption<T>,
> {
  options: readonly TOption[];
  value: T;
  onValueChange: (value: T) => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  optionClassName?: string | ((option: TOption, state: RadioCardOptionRenderState) => string);
  renderOption?: (option: TOption, state: RadioCardOptionRenderState) => React.ReactNode;
  testId?: string;
}

export function RadioCardGroup<
  T extends string = string,
  TOption extends RadioCardOption<T> = RadioCardOption<T>,
>({
  options,
  value,
  onValueChange,
  ariaLabel,
  ariaLabelledBy,
  className,
  optionClassName,
  renderOption,
  testId,
}: RadioCardGroupProps<T, TOption>) {
  const buttonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const enabledIndices = React.useMemo(
    () => options.reduce<number[]>((acc, opt, idx) => (opt.disabled ? acc : [...acc, idx]), []),
    [options],
  );

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const tabStopIndex =
    selectedIndex >= 0 && !options[selectedIndex]?.disabled
      ? selectedIndex
      : (enabledIndices[0] ?? 0);

  const moveFocusAndSelect = (targetIndex: number) => {
    const opt = options[targetIndex];
    if (!opt || opt.disabled) return;
    onValueChange(opt.value);
    buttonRefs.current[targetIndex]?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (enabledIndices.length === 0) return;
    const pos = enabledIndices.indexOf(currentIndex);
    if (pos === -1) return;

    let nextPos: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextPos = (pos + 1) % enabledIndices.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextPos = (pos - 1 + enabledIndices.length) % enabledIndices.length;
    } else if (event.key === 'Home') {
      nextPos = 0;
    } else if (event.key === 'End') {
      nextPos = enabledIndices.length - 1;
    }

    if (nextPos !== null) {
      event.preventDefault();
      moveFocusAndSelect(enabledIndices[nextPos]!);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      data-testid={testId}
      className={cn('grid gap-3 sm:gap-4', className)}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        const disabled = Boolean(option.disabled);
        const state: RadioCardOptionRenderState = { selected, disabled };
        const computedClass =
          typeof optionClassName === 'function' ? optionClassName(option, state) : optionClassName;

        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-disabled={disabled || undefined}
            disabled={disabled}
            tabIndex={index === tabStopIndex ? 0 : -1}
            data-testid={option.testId}
            onClick={() => {
              if (!disabled) onValueChange(option.value);
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              'relative flex flex-col items-start p-4 rounded-xl border text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              selected
                ? 'border-primary ring-2 ring-primary/20 bg-primary/5 text-foreground shadow-xs'
                : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/40',
              disabled && 'opacity-50 cursor-not-allowed',
              computedClass,
            )}
          >
            {renderOption ? (
              renderOption(option, state)
            ) : (
              <>
                <div className="font-semibold text-foreground text-sm">{option.label}</div>
                {option.description && (
                  <div className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    {option.description}
                  </div>
                )}
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
