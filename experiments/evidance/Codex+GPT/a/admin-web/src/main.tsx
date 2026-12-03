import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createMockApi, STORAGE_KEY } from './mock/api.ts'
import { canReadSchedules, isAdmin, isGroupAdmin } from './mock/permissions.ts'
import type { User } from './mock/types.ts'
import { Dashboard } from './pages/Dashboard.tsx'
import { Schedules } from './pages/Schedules.tsx'
import { People } from './pages/People.tsx'
import { Catalog } from './pages/Catalog.tsx'
import { Logs } from './pages/Logs.tsx'
import { Deliveries } from './pages/Deliveries.tsx'
import { Dialog, Icon, Notice, roleLabel } from './ui.tsx'
import type { IconName } from './ui.tsx'
import './styles.css'

const navigation = [
  { id: 'dashboard', name: '工作台', icon: 'dashboard' },
  { id: 'schedules', name: '行程管理', icon: 'calendar' },
  { id: 'people', name: '人员与角色', icon: 'users', admin: true },
  { id: 'catalog', name: '单位与分类', icon: 'building' },
  { id: 'logs', name: '操作日志与变更追溯', icon: 'logs' },
  { id: 'deliveries', name: '服务号推送管理', icon: 'bell', admin: true },
] as const satisfies ReadonlyArray<{ id: string, name: string, icon: IconName, admin?: boolean }>

const params = new URLSearchParams(location.search)
const initialActor = Number(params.get('user') ?? 1)
const apiFor = (id: number) => createMockApi(window.localStorage, id, params.get('date') ?? undefined)

function readRoute() {
  const [id, detail] = location.hash.slice(1).split('/')
  return { item: navigation.find(item => item.id === id) ?? navigation[0], detail: Number(detail) || undefined }
}

function scopeLabel(actor: User) {
  if (isGroupAdmin(actor)) return '集团管理员'
  if (isAdmin(actor)) return '子公司管理员'
  return roleLabel(actor.role)
}

function App() {
  const [actorId, setActorId] = useState(initialActor)
  const [route, setRoute] = useState(readRoute)
  const [resetOpen, setResetOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [resetError, setResetError] = useState('')
  const [resetKey, setResetKey] = useState(0)
  const [, setRevision] = useState(0)
  const api = apiFor(actorId)
  const actor = api.actor().data
  const canEnter = actor !== null && canReadSchedules(actor)
  const menu = navigation.filter(item => !('admin' in item) || (actor && isAdmin(actor)))
  const refresh = () => setRevision(count => count + 1)

  useEffect(() => {
    const routeChanged = () => { setRoute(readRoute()); setNotice('') }
    const storageChanged = (event: StorageEvent) => { if (event.key === STORAGE_KEY || event.key === null) refresh() }
    const locationChanged = () => {
      setActorId(Number(new URLSearchParams(location.search).get('user') ?? 1))
      routeChanged()
    }
    window.addEventListener('hashchange', routeChanged)
    window.addEventListener('popstate', locationChanged)
    window.addEventListener('storage', storageChanged)
    return () => {
      window.removeEventListener('hashchange', routeChanged)
      window.removeEventListener('popstate', locationChanged)
      window.removeEventListener('storage', storageChanged)
    }
  }, [])

  function switchActor(id: number) {
    const url = new URL(location.href)
    url.searchParams.set('user', String(id))
    history.pushState(null, '', url)
    setNotice('')
    setActorId(id)
  }

  function reset() {
    try {
      api.reset()
      setResetOpen(false)
      setNotice('已恢复初始样本')
      setResetKey(key => key + 1)
    } catch {
      setResetError('重置失败，请检查浏览器存储后重试')
    }
  }

  function content() {
    if (!actor) return <Notice error>模拟用户不可用，请从顶部切换样本，或重置本地数据。</Notice>
    if (!canEnter) {
      return <section className="panel blocked">
        <span className="metric-icon"><Icon name="lock" size={24} /></span>
        <h1>{actor.role === null ? '等待分配角色' : '当前角色无法进入管理端'}</h1>
        <p>{actor.role === null ? '请由本单位管理员为该人员分配角色。' : '可切换其他模拟身份继续查看。'}</p>
      </section>
    }
    if ('admin' in route.item && !isAdmin(actor)) return <Notice error>当前身份无权访问此模块。</Notice>
    switch (route.item.id) {
      case 'dashboard': return <Dashboard api={api} actor={actor} />
      case 'schedules': return <Schedules api={api} onSaved={refresh} detailId={route.detail} />
      case 'people': return <People api={api} actor={actor} onSaved={refresh} />
      case 'catalog': return <Catalog api={api} actor={actor} onSaved={refresh} />
      case 'logs': return <Logs api={api} actor={actor} />
      case 'deliveries': return <Deliveries api={api} onSaved={refresh} />
    }
  }

  return <div className="shell">
    <aside className="sidebar">
      <a className="brand" href="#dashboard">
        <span className="brand-mark"><Icon name="calendar" size={23} /></span>
        <span><strong>领导行程管理</strong><small>PC 管理端</small></span>
      </a>
      {canEnter && <nav aria-label="管理导航">
        {menu.map(item => <a key={item.id} href={`#${item.id}`} aria-current={route.item.id === item.id ? 'page' : undefined}>
          <Icon name={item.icon} /><span>{item.name}</span>
        </a>)}
      </nav>}
      <div className="sidebar-footer">
        <span><i /> 本地模拟环境</span>
        <button type="button" onClick={() => { setResetError(''); setResetOpen(true) }}><Icon name="reset" size={16} />重置样本</button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <nav className="breadcrumb" aria-label="面包屑">
          <a href="#dashboard">管理端</a><Icon name="right" size={14} /><span aria-current="page">{route.item.name}</span>
        </nav>
        <label className="identity">
          <span className="identity-mark"><Icon name="users" size={18} /></span>
          <span className="identity-text"><small>模拟身份</small><select aria-label="模拟身份" value={actor?.id ?? ''} onChange={event => switchActor(Number(event.target.value))}>
            {!actor && <option value="" disabled>选择模拟身份</option>}
            {api.samples().map(sample => <option key={sample.id} value={sample.id}>{sample.nickname}</option>)}
          </select></span>
        </label>
      </header>
      <main id="main">
        {notice && <Notice>{notice}</Notice>}
        <div key={`${actorId}-${route.item.id}-${resetKey}`}>{content()}</div>
      </main>
      <footer className="workspace-footer">
        <span>数据来源 · 本地样本</span>
        {actor && <span>{actor.company?.name ?? '未选择单位'} · {scopeLabel(actor)}</span>}
      </footer>
    </div>
    {resetOpen && <Dialog title="重置样本" submitText="恢复初始样本" error={resetError} onClose={() => setResetOpen(false)}
      onSubmit={event => { event.preventDefault(); reset() }}>
      <p>恢复本浏览器中的初始样本，会清除本地行程、人员、分类、日志和推送记录的修改。</p>
    </Dialog>}
  </div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
