"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useApiError } from "@/hooks/useApiError";
import { pipelineTunnelsService } from "@/services/pipelineTunnels.service";
import { pipelineStageKeys } from "@/hooks/usePipelineStages";

const tunnelKey = [...pipelineStageKeys.all, "tunnels"] as const;

export function usePipelineTunnels() {
  return useQuery({ queryKey: tunnelKey, queryFn: pipelineTunnelsService.list });
}

export function useChangePipelineTunnel() {
  const queryClient = useQueryClient();
  const getApiError = useApiError();
  const t = useTranslations("salesPipelines");
  const refresh = () => queryClient.invalidateQueries({ queryKey: tunnelKey });
  const onError = (error: unknown) => toast.error(getApiError(error));

  const replace = useMutation({
    mutationFn: pipelineTunnelsService.replace,
    onSuccess: async () => {
      toast.success(t("tunnelSaved"));
      await refresh();
    },
    onError,
  });
  const remove = useMutation({ mutationFn: pipelineTunnelsService.remove, onSuccess: refresh, onError });

  return { replace, remove, isPending: replace.isPending || remove.isPending };
}
