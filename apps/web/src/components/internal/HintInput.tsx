"use client";

import { Autocomplete, Stack, Text } from "@mantine/core";

import type { Hint } from "@/lib/staff/reportHints";

/**
 * A text field with a dropdown of suggested values, each shown with where it came from.
 * The dropdown always lists every value, not only ones matching what is typed.
 */
export function HintInput({
  label,
  value,
  onChange,
  hints,
  maxLength,
  required,
  inputEvents,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hints: Hint[];
  maxLength: number;
  required?: boolean;
  /** Hover and focus handlers on the input alone (not its label). */
  inputEvents?: Pick<React.HTMLAttributes<HTMLElement>, "onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur">;
}) {
  const sources = new Map(hints.map((h) => [h.value, h.sources]));
  return (
    <Autocomplete
      label={label}
      value={value}
      onChange={onChange}
      data={hints.map((h) => h.value)}
      filter={({ options }) => options}
      maxLength={maxLength}
      withAsterisk={required}
      maxDropdownHeight={240}
      {...inputEvents}
      renderOption={({ option }) => (
        <Stack gap={0}>
          <Text size="sm">{option.value}</Text>
          {(sources.get(option.value) ?? []).length > 0 && (
            <Text size="xs" c="dimmed">
              {sources.get(option.value)?.join(" · ")}
            </Text>
          )}
        </Stack>
      )}
    />
  );
}
