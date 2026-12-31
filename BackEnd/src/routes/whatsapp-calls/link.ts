import type { Prisma, WaCall } from "../../../generated/prisma-client/client";
import { intakeOwner, intakeTarget } from "src/common/pipeline-stages/intake";
import {
  findFirstOpenStage,
  legacyDealStageFor,
} from "src/common/pipeline-stages/default-pipeline-stages";
import { autoTasks } from "../tenants/preferences";
export async function link(tx: Prisma.TransactionClient, row: WaCall) {
  const { tenantId, phone } = row;
  const digits = phone.slice(1);
  const variants = /^996\d{9}$/.test(digits)
    ? [digits, digits.slice(3), "0" + digits.slice(3)]
    : [digits];
  await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR NO KEY UPDATE`;
  const matches = await tx.$queryRaw<
    { id: string; deleted: boolean }[]
  >`SELECT id,"deletedAt" IS NOT NULL AS deleted FROM "Contact" WHERE "tenantId"=${tenantId} AND regexp_replace(phone,'[^0-9]','','g')=ANY(${variants}::text[]) ORDER BY "deletedAt" NULLS FIRST LIMIT 2`;
  const active = matches.filter((x) => !x.deleted);
  let contactId = active.length === 1 ? active[0].id : null;
  if (!matches.length && row.direction === "inbound") {
    let target = await intakeTarget(tx, tenantId, "phone", "whatsapp-calls");
    if (!target) {
      const stage = await findFirstOpenStage(tx, tenantId);
      target = { stageId: stage.id, stage: legacyDealStageFor(stage) };
    }
    const owner = await intakeOwner(tx, tenantId, "phone");
    contactId = (
      await tx.contact.create({
        data: { tenantId, name: phone, phone, ownerId: owner.id },
      })
    ).id;
    if (target) {
      const deal = await tx.deal.create({
        data: {
          tenantId,
          contactId,
          ownerId: owner.id,
          title: phone,
          ...target,
        },
      });
      await autoTasks(
        tx,
        { id: deal.id, tenantId, ownerId: owner.id, stageId: deal.stageId },
        "new",
      );
    }
  }
  const deals = contactId
    ? await tx.deal.findMany({
        where: { tenantId, contactId, deletedAt: null },
        select: { id: true },
        take: 2,
      })
    : [];
  const chats = await tx.wazzupChatPreview.findMany({
    where: { tenantId, phone: { in: [phone, ...variants] }, deleted: false },
    select: { channelId: true },
    take: 2,
  });
  await tx.waCall.update({
    where: { id: row.id, tenantId },
    data: {
      contactId,
      dealId: deals.length === 1 ? deals[0].id : null,
      channelId: chats.length === 1 ? chats[0].channelId : null,
    },
  });
}
