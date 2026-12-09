import { axiosInstance } from "@/lib/api";

export const fieldTypes = ["STRING", "LIST", "DATE", "DATETIME", "FILE", "NUMBER", "BOOLEAN"] as const;
export type DealFieldType = typeof fieldTypes[number];
export type DealFieldValue = string | string[] | number | boolean | null;
export type DealFieldOption = { id: string; label: string; archived: boolean };
export type DealFieldSettings = {
  name: string;
  type: DealFieldType;
  hint: string;
  order: number;
  roles: string[];
  pipelines: string[];
  showEmpty: boolean;
  archived: boolean;
  options?: DealFieldOption[];
  multiple?: boolean;
  precision?: number;
  min?: number;
  max?: number;
  extensions?: string[];
  maxBytes?: number;
};
export type DealField = DealFieldSettings & { id: string };
export type DealFieldEntry = DealField & { value: DealFieldValue; fileName: string | null };

export const fieldSettingsKey = ["deal-fields", "settings"] as const;
export const dealFieldValuesKey = ["deal-fields", "values"] as const;

const fieldPath = (dealId: string, fieldId: string) => `deals/${dealId}/fields/${fieldId}`;

export const dealFieldsService = {
  async settings(): Promise<DealField[]> {
    return (await axiosInstance.get("deal-fields")).data;
  },
  async saveSettings(settings: DealFieldSettings, id?: string): Promise<DealField> {
    const response = id
      ? await axiosInstance.patch(`deal-fields/${id}`, settings)
      : await axiosInstance.post("deal-fields", settings);
    return response.data;
  },
  async list(dealId: string): Promise<DealFieldEntry[]> {
    return (await axiosInstance.get(`deals/${dealId}/fields`)).data;
  },
  async save(dealId: string, fieldId: string, value: DealFieldValue | File) {
    const path = fieldPath(dealId, fieldId);
    if (value instanceof File) {
      const data = new FormData();
      data.append("file", value);
      data.append("fileName", value.name);
      await axiosInstance.put(`${path}/file`, data, { headers: { "Content-Type": "multipart/form-data" }, timeout: 30000 });
    } else if (value === null) {
      await axiosInstance.delete(path);
    } else {
      await axiosInstance.put(path, { value });
    }
  },
  async download(dealId: string, fieldId: string, fileName: string) {
    const { data } = await axiosInstance.get<Blob>(`${fieldPath(dealId, fieldId)}/file`, { responseType: "blob" });
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
