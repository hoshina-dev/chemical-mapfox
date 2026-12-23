"use client";

import { Input, SegmentedControl, Text } from "@mantine/core";

/**
 * One of the report's either/or statements ("pobranych/dostarczonych"): staff pick the
 * word that applies; the other is crossed out on the report, and shown crossed out here.
 * Nothing is crossed out until staff pick. `value` is the word crossed out.
 */
export function CrossOutChoice<T extends string>({
  label,
  description,
  options,
  value,
  onChange,
  events,
}: {
  label: string;
  description?: string;
  /** Both words, as printed, each with the value that crosses it out. */
  options: [{ word: string; cross: T }, { word: string; cross: T }];
  /** The word crossed out (undefined: neither). */
  value: T | undefined;
  onChange: (cross: T) => void;
  events?: Pick<
    React.HTMLAttributes<HTMLElement>,
    "onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur"
  >;
}) {
  const [a, b] = options;
  // the segment chosen is the word that stays: crossing out the other one
  const other = (cross: T) => (cross === a.cross ? b.cross : a.cross);
  const kept = value === undefined ? "" : other(value);
  return (
    <Input.Wrapper label={label} description={description}>
      <SegmentedControl
        mt={4}
        fullWidth
        value={kept}
        onChange={(v) => onChange(other(v as T))}
        data={options.map((o) => ({
          value: o.cross,
          label: (
            <Text
              span
              size="sm"
              td={value === o.cross ? "line-through" : undefined}
              c={value === o.cross ? "dimmed" : undefined}
            >
              {o.word}
            </Text>
          ),
        }))}
        {...events}
      />
    </Input.Wrapper>
  );
}
