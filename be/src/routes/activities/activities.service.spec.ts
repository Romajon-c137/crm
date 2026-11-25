import { AbilityBuilder, createMongoAbility } from '@casl/ability'
import { HttpException, HttpStatus } from '@nestjs/common'
import { ActivityErrorCode, DealErrorCode } from 'src/common/errors'
import { ActivitiesService } from './activities.service'

const user = { userId: 'u1', role: 'SALES_REP', tenantId: 't1' }

describe('ActivitiesService read scope', () => {
  const activitiesRepo = {
    findAllByContact: jest.fn().mockResolvedValue([]),
    findAllByDeal: jest.fn().mockResolvedValue([]),
  }
  const contactsRepo = { findOne: jest.fn().mockResolvedValue({ id: 'c1', ownerId: 'u1' }) }
  const dealRepo = { findOne: jest.fn().mockResolvedValue({ id: 'd1', ownerId: 'u1', stageId: 's1' }) }
  const casl = { createForUser: jest.fn(), getPipelineVisibility: jest.fn().mockResolvedValue(null) }
  const service = new ActivitiesService(
    activitiesRepo as never,
    contactsRepo as never,
    dealRepo as never,
    {} as never,
    casl as never,
    {} as never,
  )

  beforeEach(() => {
    jest.clearAllMocks()
    casl.getPipelineVisibility.mockResolvedValue(null)
  })

  it('applies Activity OWN to the nested contact list', async () => {
    const { can, build } = new AbilityBuilder(createMongoAbility)
    can('read', 'Contact')
    can('read', 'Activity', { userId: user.userId })
    casl.createForUser.mockResolvedValue(build())

    await service.getByContact(user.tenantId, 'c1', user)

    expect(activitiesRepo.findAllByContact).toHaveBeenCalledWith('c1', { userId: user.userId })
  })

  it('rejects a nested contact list when Activity scope is NONE', async () => {
    const { can, build } = new AbilityBuilder(createMongoAbility)
    can('read', 'Contact')
    casl.createForUser.mockResolvedValue(build())

    const error = await service.getByContact(user.tenantId, 'c1', user).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(HttpException)
    expect((error as HttpException).getStatus()).toBe(HttpStatus.FORBIDDEN)
    expect(((error as HttpException).getResponse() as { code: string }).code).toBe(ActivityErrorCode.FORBIDDEN_LIST)
    expect(activitiesRepo.findAllByContact).not.toHaveBeenCalled()
  })

  it('requires full deal access before returning nested activity details', async () => {
    const { can, build } = new AbilityBuilder(createMongoAbility)
    can('read', 'Deal')
    can('read', 'Activity')
    casl.createForUser.mockResolvedValue(build())
    casl.getPipelineVisibility.mockResolvedValue({ canOpen: () => false })

    const error = await service.getByDeal(user.tenantId, 'd1', user).catch((caught: unknown) => caught)

    expect((error as HttpException).getStatus()).toBe(HttpStatus.NOT_FOUND)
    expect(((error as HttpException).getResponse() as { code: string }).code).toBe(DealErrorCode.NOT_FOUND)
    expect(activitiesRepo.findAllByDeal).not.toHaveBeenCalled()
  })

  it('applies deal visibility to activities nested under a contact', async () => {
    const { can, build } = new AbilityBuilder(createMongoAbility)
    can('read', 'Contact')
    can('read', 'Activity')
    casl.createForUser.mockResolvedValue(build())
    const dealFilter = { stageId: 'visible-stage' }
    casl.getPipelineVisibility.mockResolvedValue({ dealFilter })

    await service.getByContact(user.tenantId, 'c1', user)

    expect(activitiesRepo.findAllByContact).toHaveBeenCalledWith('c1', { visibility: dealFilter })
  })
})
