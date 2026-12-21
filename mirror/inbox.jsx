import { useState } from "react";
import { DealChats } from "@/app/[locale]/(dashboard)/chat/_components/ClientChats";
import { useMe } from "@/hooks/useAuth";
export function WazzupFrame() {
  const { data: me } = useMe();
  const [search, setSearch] = useState("");
  return me ? (
    <DealChats
      tenantId={me.tenantId}
      userId={me.id}
      search={search}
      setSearch={setSearch}
    />
  ) : null;
}
