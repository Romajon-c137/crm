import { axiosInstance } from "@/lib/api";

export type Recipient = {
  avatarUrl?: string | null;
  phone: string;
  name: string;
  dealId: string;
  deal: string;
  stage: string;
  values: Record<string, string>;
  status: "queued" | "skipped" | "sending" | "sent" | "delivered" | "read" | "error" | "unknown";
  reason?: string | null;
  messageId?: string | null;
  repliedAt?: string | null;
};

export type ExtraRecipient = {id?:string; name:string; phone:string};
export type CampaignInput = {
  extra:ExtraRecipient[];
  name: string;
  text: string;
  stageIds: string[];
  excludedPhones: string[];
  minSeconds: number;
  maxSeconds: number;
  startHour: number;
  endHour: number;
  days: number[];
  scheduledAt: string | null;
  channelId: string;
};

export type Campaign = CampaignInput & {
  id: string;
  status: "draft" | "scheduled" | "running" | "paused" | "stopped" | "completed";
  createdAt: string;
  skipped?: number;
  blockedReason?: string | null;
  total: number;
  sent: number;
  read: number;
  delivered: number;
  replied: number;
  errors: number;
  reason?: string | null;
};

export type CampaignAction = "start" | "schedule" | "unschedule" | "pause" | "stop" | "resume";
export type CampaignDetail = Campaign & { recipients: Recipient[]; revision: string };
export type CampaignOptions = {
  defaults?: import("@/hooks/useCompany").Marketing;
  channel: { id: string; phone: string } | null;
  stages: { id: string; name: string; pipeline: string }[];
  fields: { key: string; label: string; group: "contact" | "deal" }[];
  exclusions: string[];
};

const path = "campaigns";

export const campaignsService = {
  async options() {
    return (await axiosInstance.get<CampaignOptions>(path + "/options")).data;
  },
  async list() {
    return (await axiosInstance.get<Campaign[]>(path)).data;
  },
  async detail(id: string) {
    return (await axiosInstance.get<CampaignDetail>(path + "/" + encodeURIComponent(id))).data;
  },
  async preview(stageIds: string[], text: string, extra:ExtraRecipient[], signal: AbortSignal) {
    return (await axiosInstance.post<Recipient[]>(path + "/preview", { stageIds, text, extra }, { signal })).data;
  },
  async save(data: CampaignInput & { phones: string[] }, id?: string) {
    return id
      ? (await axiosInstance.put<Campaign>(path + "/" + encodeURIComponent(id), data)).data
      : (await axiosInstance.post<Campaign>(path, data)).data;
  },
  async action(id: string, action: CampaignAction, revision?: string, scheduledAt?: string) {
    await axiosInstance.post(path + "/" + encodeURIComponent(id) + "/" + action, { revision, scheduledAt });
  },
  async exclusion(phone: string, remove: boolean) {
    await axiosInstance.post(path + "/exclusions", { phone, remove });
  },
};
