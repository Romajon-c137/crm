"use client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { useMe } from "./useAuth";
import { axiosInstance } from "@/lib/api";

export type ContactFolder = {
  id: string;
  name: string;
  parentId: string | null;
  count: number;
};
type FolderData = { folders: ContactFolder[]; total: number; unfiled: number };
type Command =
  | { action: "create"; name: string; parentId: string | null }
  | { action: "rename"; id: string; name: string }
  | { action: "delete"; id: string }
  | { action: "move"; ids: string[]; folderId: string | null };
export function useContactFolders() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["contacts", "folders", me?.tenantId, me?.id],
    enabled: !!me,
    queryFn: async () =>
      (await axiosInstance.get<FolderData>("contact-folders")).data,
    retry: false,
  });
}
export function useFolderAction() {
  const client = useQueryClient(),
    ru = useLocale() === "ru";
  return useMutation({
    mutationFn: async (input: Command) =>
      (await axiosInstance.post("contact-folders", input)).data,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["contacts"] });
    },
    onError: (error) =>
      toast.error(
        isAxiosError(error) && error.response?.status === 409
          ? ru
            ? "Папка с таким именем уже существует"
            : "Folder already exists"
          : ru
            ? "Не удалось изменить папку. Проверьте права и название."
            : "Could not update folder. Check name and permissions.",
      ),
  });
}
