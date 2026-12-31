import type { SalesPipeline } from "@/services/pipelines.service";

export function pipelineDisplayName(pipeline: SalesPipeline, defaultLabel: string) {
  return pipeline.isDefault && pipeline.name === "Основная" ? defaultLabel : pipeline.name;
}
