import { z } from "zod";

import { UserSchema } from "./auth.schema";

export const UserOptionSchema = UserSchema.pick({
  id: true,
  email: true,
  name: true,
}).extend({ phone:z.string().optional(), role: z.string(), avatarUrl: z.string().nullish() });

export const GetUsersResSchema = z.union([
  z.array(UserOptionSchema),
  z.object({
    data: z.array(UserOptionSchema),
  }),
]);

export type UserOption = z.infer<typeof UserOptionSchema>;
