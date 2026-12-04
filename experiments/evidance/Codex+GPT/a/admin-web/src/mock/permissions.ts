import type { Leader, User } from './types.ts'

export function isAdmin(actor: User): boolean {
  return actor.role === 'admin'
}

export function isGroupAdmin(actor: User): boolean {
  return isAdmin(actor) && actor.company?.type === 'group'
}

export function canReadSchedules(actor: User): boolean {
  return isAdmin(actor) || actor.role === 'leader' || actor.role === 'minister'
}

export function canViewScheduleCompany(actor: User, companyId?: number): boolean {
  return isAdmin(actor) || actor.role === 'leader'
    || (actor.role === 'minister' && actor.companyId !== undefined && actor.companyId === companyId)
}

export function canManageSchedule(actor: User, leader?: Leader): boolean {
  if (!leader) return false
  if (actor.role === 'leader') return actor.id === leader.userId
  return isGroupAdmin(actor) || (isAdmin(actor) && actor.companyId !== undefined && actor.companyId === leader.companyId)
}

export function canUpdateUser(actor: User, target: User): boolean {
  return isAdmin(actor) && (target.role !== null
    || (target.companyId !== undefined && target.companyId === actor.companyId))
}
