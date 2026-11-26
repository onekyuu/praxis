import { Component, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import seed from './mock-data.json'
import { createMockApi, STORAGE_KEY, TEST_DATE } from './mock-api.ts'
import { roleLabel } from './format.ts'
import { Badge, Button, Dialog, PageHeading } from './ui.tsx'
import { DashboardPage } from './DashboardPage.tsx'
import { SchedulesPage } from './SchedulesPage.tsx'
import { PeoplePage } from './PeoplePage.tsx'
import { CatalogPage } from './CatalogPage.tsx'
import { LogsPage } from './LogsPage.tsx'
import { PushPage } from './PushPage.tsx'
import './styles.css'

const pages = [
  { id: 'dashboard', label: '工作台', icon: 'dashboard', view: DashboardPage },
  { id: 'schedules', label: '行程管理', icon: 'schedule', view: SchedulesPage },
  { id: 'people', label: '人员与角色', icon: 'people', view: PeoplePage },
  { id: 'catalog', label: '单位与分类', icon: 'catalog', view: CatalogPage },
  { id: 'logs', label: '操作日志与变更追溯', icon: 'logs', view: LogsPage },
  { id: 'push', label: '服务号推送管理', icon: 'push', view: PushPage },
]

function App() {
  const [location, setLocation] = useState(window.location.href)
  const [, setRevision] = useState(0)
  const [message, setMessage] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  const [resetError, setResetError] = useState('')
  const [resetCount, setResetCount] = useState(0)
  const refresh = () => setRevision(revision => revision + 1)

  useEffect(() => {
    function syncLocation() { setLocation(window.location.href); setMessage('') }
    function syncStorage(event: StorageEvent) {
      if (event.key === STORAGE_KEY || event.key === null) setRevision(revision => revision + 1)
    }
    window.addEventListener('hashchange', syncLocation)
    window.addEventListener('popstate', syncLocation)
    window.addEventListener('storage', syncStorage)
    return () => {
      window.removeEventListener('hashchange', syncLocation)
      window.removeEventListener('popstate', syncLocation)
      window.removeEventListener('storage', syncStorage)
    }
  }, [])

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''), 4400)
    return () => window.clearTimeout(timer)
  }, [message])

  const url = new URL(location)
  const userId = Number(url.searchParams.get('userId') ?? 1)
  const today = url.searchParams.get('date') ?? TEST_DATE
  const api = createMockApi(localStorage, userId, today)
  const actor = api.actor
  const allowed = actor.role === 'admin' ? pages : actor.role ? pages.filter(page => page.id === 'schedules') : []
  const page = allowed.find(item => item.id === url.hash.slice(1).split('?')[0]) ?? allowed[0]
  const Page = page?.view

  function switchRole(value: string) {
    window.history.pushState(null, '', `?userId=${value}&date=${today}`)
    setLocation(window.location.href)
    setMessage('')
  }

  function reset() {
    try {
      api.reset()
      setResetCount(count => count + 1)
      setResetOpen(false)
      setMessage('已恢复初始样本')
    } catch (error) {
      setResetError(error instanceof Error ? error.message : '样本重置失败。')
    }
  }

  return <div className="shell">
    <aside className="sidebar">
      <a className="brand" href={allowed[0] ? `#${allowed[0].id}` : '#pending'}>
        <span className="brand-mark" aria-hidden="true"><i className="glyph glyph--schedule" /></span>
        <div><strong>日程评测平台</strong><span>PC 管理端</span></div>
      </a>
      {allowed.length > 0 && <nav aria-label="管理模块">
        {allowed.map(item => <a key={item.id} href={`#${item.id}`} aria-current={page?.id === item.id ? 'page' : undefined}>
          <i className={`glyph glyph--${item.icon}`} aria-hidden="true" /><span>{item.label}</span>
        </a>)}
      </nav>}
      <div className="sidebar-foot"><span aria-hidden="true" />本地模拟环境</div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <nav className="breadcrumbs" aria-label="面包屑"><span>管理端</span><span aria-hidden="true">/</span><strong aria-current="page">{page?.label ?? '待分配角色'}</strong></nav>
        <div className="account">
          <label className="identity"><span>模拟角色</span>
            <select aria-label="模拟角色" value={actor.id} onChange={event => switchRole(event.target.value)}>
              {seed.users.data.list.map(user => <option key={user.id} value={user.id}>{user.nickname}</option>)}
            </select>
          </label>
          <Button variant="quiet" onClick={() => { setResetError(''); setResetOpen(true) }}>重置样本</Button>
          <span className="avatar" aria-hidden="true">{actor.nickname.slice(0, 1)}</span>
        </div>
      </header>
      <main className="content" id="main-content">
        {Page ? <Page key={`${userId}:${url.hash}:${resetCount}`} api={api} today={today} onChange={refresh} notify={setMessage} />
          : <><PageHeading title="待分配角色" /><section className="panel pending">
            <Badge tone="amber">{roleLabel(actor.role)}</Badge><h2>{actor.nickname}</h2>
            <p>所属单位为{actor.company?.name ?? '待选择'}。分配小程序角色后，即可使用对应模块。</p>
          </section></>}
      </main>
    </div>
    <div className="toast-region" role="status" aria-live="polite">{message && <div className="toast">{message}</div>}</div>
    {resetOpen && <Dialog title="重置本地样本" description="重置将清除当前浏览器在本平台保存的编辑与模拟推送记录，并恢复交付初始数据。"
      onClose={() => setResetOpen(false)}>
      {resetError && <p className="notice error" role="alert">{resetError}</p>}
      <div className="dialog-actions"><Button onClick={() => setResetOpen(false)}>取消</Button><Button variant="primary" onClick={reset}>恢复初始数据</Button></div>
    </Dialog>}
  </div>
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { message: string }> {
  state = { message: '' }

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : '无法打开工作台。' }
  }

  render() {
    if (!this.state.message) return this.props.children
    return <main className="content"><PageHeading title="无法打开工作台" />
      <section className="panel pending"><p role="alert">{this.state.message}</p>
        <a href={window.location.pathname}>返回默认样本</a></section>
    </main>
  }
}

createRoot(document.getElementById('root')!).render(<AppErrorBoundary><App /></AppErrorBoundary>)
