/** A column of `DataTable`. What a cell shows is the slot of its `key`, or the row's own value. */
export interface Column {
  key: string;
  label: string;
  align?: "right";
  mono?: boolean;
  class?: string;
  /** Leaves the table when the window is narrower than this. */
  from?: "md" | "lg" | "xl";
}

export const FROM: Record<NonNullable<Column["from"]>, string> = {
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};
