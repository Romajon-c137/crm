import { z } from "zod";
import { axiosInstance } from "@/lib/api";

const tunnel = z.object({ sourceStageId: z.string(), targetStageId: z.string() });

export type PipelineTunnel = z.infer<typeof tunnel>;

export const pipelineTunnelsService = {
  async list() {
    const { data } = await axiosInstance.get("pipeline-tunnels");
    return z.array(tunnel).parse(data);
  },
  async replace({ sourceStageId, targetStageId }: PipelineTunnel) {
    await axiosInstance.put(`pipeline-tunnels/${sourceStageId}`, { targetStageId });
  },
  async remove(sourceStageId: string) {
    await axiosInstance.delete(`pipeline-tunnels/${sourceStageId}`);
  },
};
