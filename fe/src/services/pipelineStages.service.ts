import { axiosInstance } from "@/lib/api";
import {
  CreatePipelineStageBodyType,
  GetPipelineStagesResSchema,
  PipelineStage,
  ReorderPipelineStagesBodyType,
  UpdatePipelineStageBodyType,
} from "@/lib/validations/pipelineStages.schema";

export const pipelineStagesService = {
  getAll: async (pipelineId?: string, stageId?: string, all?: boolean): Promise<PipelineStage[]> => {
    const res = await axiosInstance.get("pipeline-stages", { params: { pipelineId, stageId, all } });
    return GetPipelineStagesResSchema.parse(res.data);
  },

  create: async (data: CreatePipelineStageBodyType, pipelineId?: string): Promise<PipelineStage> => {
    const res = await axiosInstance.post("pipeline-stages", data, { params: { pipelineId } });
    return res.data;
  },

  update: async (
    id: string,
    data: UpdatePipelineStageBodyType,
    pipelineId?: string,
  ): Promise<PipelineStage> => {
    const res = await axiosInstance.patch(`pipeline-stages/${id}`, data, { params: { pipelineId } });
    return res.data;
  },

  reorder: async (data: ReorderPipelineStagesBodyType, pipelineId?: string): Promise<PipelineStage[]> => {
    const res = await axiosInstance.patch("pipeline-stages/reorder", data, { params: { pipelineId } });
    return res.data;
  },

  // targetStageId receives the stage's deals, soft-deleted ones included.
  delete: async (id: string, targetStageId: string, pipelineId?: string): Promise<void> => {
    await axiosInstance.delete(`pipeline-stages/${id}`, {
      params: { targetStageId, pipelineId },
    });
  },
};
