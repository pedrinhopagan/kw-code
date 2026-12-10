import * as Arr from "effect/Array";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import type { ProviderInstanceEntry } from "~/providerInstances";

const PROVIDER_ORDER_KEY = "t3code:kw:provider-order:v1";
const ProviderOrder = Schema.Array(Schema.String);
const EMPTY_ORDER: ReadonlyArray<string> = [];

export function useProviderOrder() {
  const [order, setOrder] = useLocalStorage(PROVIDER_ORDER_KEY, EMPTY_ORDER, ProviderOrder);
  const rank = new Map(order.map((id, index) => [id, index] as const));
  return {
    sort: (entries: ReadonlyArray<ProviderInstanceEntry>) =>
      Arr.sort(
        entries,
        Order.mapInput(
          Order.Number,
          (entry: ProviderInstanceEntry) => rank.get(entry.instanceId) ?? Number.POSITIVE_INFINITY,
        ),
      ),
    move: (visibleIds: ReadonlyArray<string>, activeId: string, overId: string) => {
      const from = visibleIds.indexOf(activeId);
      const to = visibleIds.indexOf(overId);
      if (from === -1 || to === -1 || from === to) return;
      const moved = visibleIds.filter((id) => id !== activeId);
      moved.splice(to, 0, activeId);
      setOrder((current) => [...moved, ...current.filter((id) => !moved.includes(id))]);
    },
  };
}
