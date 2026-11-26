import type { LeaderProfile, MockState, Schedule, User } from './types.ts'

export class MockError extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

export function requireActor(actor: User | undefined): User {
  if (!actor?.role) throw new MockError(403, '当前样本尚未分配角色或不存在')
  return actor
}

export function requireAdmin(actor: User | undefined) {
  if (actor?.role !== 'admin') throw new MockError(403, '权限不足，仅管理员可执行此操作')
  return actor
}

export function isGroupAdmin(actor: User) {
  return actor.role === 'admin' && actor.company?.type === 'group'
}

export function sameCompany(actor: User, companyId?: number) {
  return actor.companyId !== undefined && actor.companyId === companyId
}

export function canSeeLeader(actor: User, leader: LeaderProfile) {
  return actor.role === 'admin' || actor.role === 'leader' || sameCompany(actor, leader.companyId)
}

export function canSeeSchedule(state: MockState, actor: User, schedule: Schedule) {
  if (actor.role !== 'minister') return true
  return state.leaders.data.list.some(leader => leader.userId === schedule.leaderId && sameCompany(actor, leader.companyId))
}

export function canManageSchedule(actor: User, leader: LeaderProfile) {
  if (actor.role === 'leader') return actor.id === leader.userId
  return isGroupAdmin(actor) || (actor.role === 'admin' && sameCompany(actor, leader.companyId))
}

export function isAssignableLeader(state: MockState, leader: LeaderProfile) {
  return leader.isActive && state.users.data.list.some(user => user.id === leader.userId && user.role === 'leader')
}
