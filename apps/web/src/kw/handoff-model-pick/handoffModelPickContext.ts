import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { createContext } from "react";

export type PickModel = (instanceId: ProviderInstanceId, model: string) => void;

export const HandoffModelPickContext = createContext<PickModel | null>(null);
