"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { pipelinesService, type SalesPipeline } from "@/services/pipelines.service";
import { toast } from "sonner";
import { useApiError } from "@/hooks/useApiError";

export const pipelineListKey = ["sales-pipelines"] as const;

export function usePipelines() {
  return useQuery({ queryKey: pipelineListKey, queryFn: pipelinesService.list });
}

export function useCreatePipeline() {
  const queryClient = useQueryClient();
  const handleApiError = useApiError();

  return useMutation({
    mutationFn: pipelinesService.create,
    onSuccess: (pipeline) => {
      queryClient.setQueryData<SalesPipeline[]>(pipelineListKey, (current) =>
        current?.some(({ id }) => id === pipeline.id) ? current : [...(current ?? []), pipeline],
      );
      void queryClient.invalidateQueries({ queryKey: ["intake-pipeline"] });
      void queryClient.invalidateQueries({ queryKey: pipelineListKey });
    },
    onError: (error) => toast.error(handleApiError(error)),
  });
}

export function useRenamePipeline() {
  const queryClient = useQueryClient();
  const handleApiError = useApiError();

  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => pipelinesService.rename(id, name),
    onSuccess: (pipeline) => {
      queryClient.setQueryData<SalesPipeline[]>(pipelineListKey, (current) =>
        current?.map((item) => item.id === pipeline.id ? pipeline : item),
      );
      void queryClient.invalidateQueries({ queryKey: ["intake-pipeline"] });
      void queryClient.invalidateQueries({ queryKey: pipelineListKey });
    },
    onError: (error) => toast.error(handleApiError(error)),
  });
}
