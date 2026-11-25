import { CaslAbilityFactory } from 'src/common/casl/casl-ability.factory'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { Injectable } from '@nestjs/common'
import { TasksRepository } from './tasks.repo'
import { GetMyTasksQueryType, GetMyTasksResType } from './tasks.model'

@Injectable()
export class TasksService {
  constructor(
    private readonly tasksRepo: TasksRepository,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  async getMine(user: AccessTokenPayload, query: GetMyTasksQueryType): Promise<GetMyTasksResType> {
    const policy = await this.abilities.getPipelineVisibility(user)
    const { data, total } = await this.tasksRepo.findMineByTenant(user.tenantId, user.userId, query, policy?.dealFilter)
    return {
      data,
      total,
      page: query.page,
      limit: query.limit,
    }
  }
}
