import { z } from "zod";
import { axiosInstance } from "@/lib/api";

const pipelineSchema = z.object({
  id: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
});

export type SalesPipeline = z.infer<typeof pipelineSchema>;

export const pipelinesService = {
  async list() {
    const { data } = await axiosInstance.get("pipelines");
    return z.array(pipelineSchema).parse(data);
  },
  async rename(id: string, name: string) {
    const { data } = await axiosInstance.patch(`pipelines/${id}`, { name });
    return pipelineSchema.parse(data);
  },
  async create(name: string) {
    const { data } = await axiosInstance.post("pipelines", { name });
    return pipelineSchema.parse(data);
  },
};
