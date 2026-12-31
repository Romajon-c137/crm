import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common'
import Redis from 'ioredis'
import envConfig from '../config'

export class RefreshSessionGenerationChangedError extends Error {}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private redis: Redis
  private readonly subscribers = new Set<Redis>()

  onModuleInit() {
    const useTls = envConfig.REDIS_TLS === 'true'
    this.redis = new Redis({
      host: envConfig.REDIS_HOST,
      port: envConfig.REDIS_PORT,
      password: process.env.REDIS_PASSWORD,
      tls: useTls ? {} : undefined,
    })

    this.redis.on('connect', () => {
      console.log('✓ Redis connected')
    })

    this.redis.on('error', (err) => {
      console.error('✗ Redis error:', err)
    })
  }

  onModuleDestroy() {
    // ioredis `disconnect()` is synchronous (immediate socket close), so there
    // is nothing to await here.
    for (const subscriber of this.subscribers) subscriber.disconnect()
    this.redis.disconnect()
  }

  getClient(): Redis {
    return this.redis
  }

  // Utility methods
  async set(key: string, value: unknown, expiresIn?: number) {
    if (expiresIn) {
      await this.redis.setex(key, expiresIn, JSON.stringify(value))
    } else {
      await this.redis.set(key, JSON.stringify(value))
    }
  }

  async get(key: string) {
    const value = await this.redis.get(key)
    return value ? JSON.parse(value) : null
  }

  async delete(key: string) {
    await this.redis.del(key)
  }

  async addToSet(key: string, member: string, expiresIn?: number) {
    await this.redis.sadd(key, member)
    if (expiresIn) {
      await this.redis.expire(key, expiresIn)
    }
  }

  async storeRefreshSession(
    refreshToken: string,
    session: { userId: string; role: string; tenantId: string; sid?:string },
    ttlSeconds: number,
    expectedGeneration?: number,
  ) {
    const result = await this.redis.eval(
      `local generation = tonumber(redis.call('get', KEYS[3]) or '0')
       if ARGV[4] ~= '' and generation ~= tonumber(ARGV[4]) then return -1 end
       local session = cjson.decode(ARGV[2])
       session.generation = generation
       redis.call('setex', KEYS[1], ARGV[1], cjson.encode(session))
       redis.call('sadd', KEYS[2], ARGV[3])
       redis.call('expire', KEYS[2], ARGV[1])
       return generation`,
      3,
      `auth:refresh:${refreshToken}`,
      `auth:refresh:user:${session.userId}`,
      `auth:refresh:generation:${session.userId}`,
      ttlSeconds,
      JSON.stringify(session),
      refreshToken,
      expectedGeneration ?? '',
    )
    if (Number(result) === -1) throw new RefreshSessionGenerationChangedError()
    return Number(result)
  }

  async getRefreshSessionGeneration(userId: string): Promise<number> {
    return Number((await this.redis.get(`auth:refresh:generation:${userId}`)) ?? 0)
  }

  async deleteUserRefreshSessions(userId: string): Promise<number> {
    return Number(
      await this.redis.eval(
        `redis.call('incr', KEYS[2])
         local tokens = redis.call('smembers', KEYS[1])
         for _, token in ipairs(tokens) do
           redis.call('del', ARGV[1] .. token)
         end
         redis.call('del', KEYS[1])
         return #tokens`,
        2,
        `auth:refresh:user:${userId}`,
        `auth:refresh:generation:${userId}`,
        'auth:refresh:',
      ),
    )
  }

  async getSetMembers(key: string): Promise<string[]> {
    return this.redis.smembers(key)
  }

  async removeFromSet(key: string, member: string) {
    await this.redis.srem(key, member)
  }

  async publish(channel: string, value: unknown) {
    await this.redis.publish(channel, JSON.stringify(value))
  }

  async subscribe(channel: string, listener: (value: unknown) => void): Promise<() => void> {
    const subscriber = this.redis.duplicate()
    this.subscribers.add(subscriber)
    subscriber.on('message', (receivedChannel, message) => {
      if (receivedChannel !== channel) return
      try {
        listener(JSON.parse(message))
      } catch {
        // Ignore malformed messages from outside this application.
      }
    })
    await subscriber.subscribe(channel)
    return () => {
      this.subscribers.delete(subscriber)
      subscriber.disconnect()
    }
  }

  async acquireLock(key: string, owner: string, ttlSeconds: number): Promise<boolean> {
    return (await this.redis.set(key, owner, 'EX', ttlSeconds, 'NX')) === 'OK'
  }

  async releaseLock(key: string, owner: string): Promise<void> {
    await this.redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      key,
      owner,
    )
  }

  async clear() {
    await this.redis.flushdb()
  }
  // Increment tenant cache version by 1 (invalidate all old cache)
  async invalidateTenantCache(tenantId: string): Promise<number> {
    const key = `cache:tenant_version:${tenantId}`
    return await this.redis.incr(key)
  }

  // Get current cache version of tenant
  async getTenantCacheVersion(tenantId: string): Promise<string> {
    const key = `cache:tenant_version:${tenantId}`
    let version = await this.redis.get(key)
    if (!version) {
      version = '1'
      await this.redis.set(key, version)
    }
    return version
  }
}
