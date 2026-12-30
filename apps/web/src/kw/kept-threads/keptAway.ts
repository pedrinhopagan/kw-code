import { createContext, use, useState } from "react";

export const KeptAwayContext = createContext(false);

export function useKeptAway(): boolean {
  return use(KeptAwayContext);
}

export function createHolder<T>() {
  let held: { readonly value: T } | null = null;
  return (away: boolean, value: T): T => {
    if (!away || held === null) held = { value };
    return held.value;
  };
}

export function useHeldWhileAway<T>(away: boolean, value: T): T {
  const [hold] = useState(createHolder<T>);
  return hold(away, value);
}
