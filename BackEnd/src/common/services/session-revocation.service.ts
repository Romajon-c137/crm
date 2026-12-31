import { Injectable } from '@nestjs/common'
import { RedisService } from './redis.service'

export const SESSION_REVOKED_CHANNEL = 'auth:session-revoked'

@Injectable()
export class SessionRevocationService {
  constructor(private readonly redisService: RedisService) {}

  async revokeUser(userId: string) {
    // A legacy member id may equal the global identity id. Never purge
    // the account's refresh-token index on local deactivation.
    await this.redisService.publish(SESSION_REVOKED_CHANNEL,{userId})
  }
}
