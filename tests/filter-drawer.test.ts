import { expect, test } from "bun:test";
import { filterDrawerState } from "../src/lib/filter/quick-filter-store";

test("filters only open by default on wide screens", () => {
  expect(filterDrawerState(null, true, true, true)).toEqual({ isDocked: true, isOpen: true });
  expect(filterDrawerState(null, true, false, true)).toEqual({ isDocked: true, isOpen: false });
  expect(filterDrawerState(null, false, false, true)).toEqual({ isDocked: false, isOpen: false });
});

test("session preferences win over screen width while filters are registered", () => {
  expect(filterDrawerState(false, true, true, true).isOpen).toBe(false);
  expect(filterDrawerState(true, false, false, true)).toEqual({ isDocked: false, isOpen: true });
  expect(filterDrawerState(true, true, true, false).isOpen).toBe(false);
  expect(filterDrawerState(null, true, true, false).isOpen).toBe(false);
});
