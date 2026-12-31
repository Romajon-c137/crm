import { axiosInstance } from "@/lib/api";
import type { DealField } from "./deal-fields.service";
export const standardFields = [
  "title",
  "ownerId",
  "value",
  "deadline",
  "closeDate",
  "note",
] as const;
export type StandardField = (typeof standardFields)[number];
type CreationForm = {
  standard: StandardField[];
  fields: Omit<DealField, "roles" | "pipelines">[];
};
const path = "deal-fields/creation";
export const creationKey = ["deal-fields", "creation"] as const;
export const creationService = {
  async selection(): Promise<string[]> {
    return (await axiosInstance.get(path)).data;
  },
  async save(keys: string[]): Promise<string[]> {
    return (await axiosInstance.put(path, keys)).data;
  },
  async form(stageId: string): Promise<CreationForm> {
    return (await axiosInstance.get(path, { params: { stageId } })).data;
  },
};
