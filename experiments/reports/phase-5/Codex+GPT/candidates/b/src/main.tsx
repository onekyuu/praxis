import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Icon } from './components/Icon.tsx'
import { Dialog, EditForm, PageHeader, roleNames } from './components/ui.tsx'
import type { RunWrite } from './components/ui.tsx'
import { createMockApi } from './mock/api.ts'
import { createStore, sampleActors, storageKey } from './mock/store.ts'
import { exampleDate } from './mock/time.ts'
import { Dashboard } from './pages/Dashboard.tsx'
import { Deliveries } from './pages/Deliveries.tsx'
import { Logs } from './pages/Logs.tsx'
import { Organization } from './pages/Organization.tsx'
import { People } from './pages/People.tsx'
import { Schedules } from './pages/Schedules.tsx'
import './styles.css'

const modules = [
  { id: 'dashboard', name: '工作台', icon: 'dashboard' },
  { id: 'schedules', name: '行程管理', icon: 'calendar' },
  { id: 'people', name: '人员与角色', icon: 'people' },
  { id: 'organization', name: '单位与分类', icon: 'company' },
  { id: 'logs', name: '操作日志与变更追溯', icon: 'logs' },
  { id: 'deliveries', name: '服务号推送管理', icon: 'send' },
] as const
const params = new URLSearchParams(window.location.search)
const actorId = params.has('user') ? Number(params.get('user')) : 1
const store = createStore(window.localStorage)
const api = createMockApi(store, actorId, params.get('date') ?? exampleDate)

function App() {
  const [hash, setHash] = useState(window.location.hash)
  const [, refresh] = useState(0)
  const [creating, setCreating] = useState(false)
  const [reset, setReset] = useState(false)
  const [notice, setNotice] = useState('')
  const actor = api.context()
  const links = actor?.role === 'admin' ? modules : actor?.role ? modules.filter(item => item.id === 'schedules') : []
  const current = links.find(item => '#' + item.id === hash) ?? links[0]

  useEffect(() => {
    function onHashChange() {
      setHash(window.location.hash)
      if (window.location.hash !== '#schedules') setCreating(false)
    }
    function onStorage(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) refresh(value => value + 1)
    }
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4800)
    return () => window.clearTimeout(timer)
  }, [notice])

  const write: RunWrite = async (action, message) => {
    const result = navigator.locks ? await navigator.locks.request(storageKey, action) : action()
    refresh(value => value + 1)
    if (message) setNotice(message)
    return result
  }

  function changeActor(value: string) {
    const url = new URL(window.location.href)
    url.searchParams.set('user', value)
    url.hash = ''
    window.location.assign(url)
  }

  function beginSchedule() {
    window.location.hash = 'schedules'
    setCreating(true)
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href={links[0] ? '#' + links[0].id : '#'} aria-label="日程评测平台首页">
        <span className="brand-icon"><Icon name="logo" size={24} /></span>
        <span><strong>日程评测</strong><small>管理平台</small></span>
      </a>
      {links.length > 0 && <nav aria-label="业务导航" className="sidebar-nav">
        <span className="nav-label">业务管理</span>
        {links.map(item => <a key={item.id} href={'#' + item.id}
          aria-current={current?.id === item.id ? 'page' : undefined}>
          <Icon name={item.icon} size={19} /><span>{item.name}</span>
        </a>)}
      </nav>}
      <div className="sidebar-footer">
        <div className="environment"><span />本地模拟环境</div>
        <button className="reset-button" onClick={() => setReset(true)}><Icon name="reset" size={16} />重置样本</button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <nav className="breadcrumb" aria-label="面包屑">
          <span>日程评测平台</span><Icon name="chevron" size={14} />
          <strong aria-current="page">{current?.name ?? '样本身份'}</strong>
        </nav>
        <div className="top-tools">
          <span className="top-date"><Icon name="calendar" size={16} />{api.date}</span>
          <div className="actor">
            <span className="actor-avatar"><Icon name="people" size={17} /></span>
            <label className="sr-only" htmlFor="sample-actor">模拟身份</label>
            <select id="sample-actor" value={sampleActors.some(sample => sample.id === actorId) ? actorId : ''} onChange={event => changeActor(event.target.value)}>
              {!sampleActors.some(sample => sample.id === actorId) && <option value="">选择模拟身份</option>}
              {sampleActors.map(sample => <option key={sample.id} value={sample.id}>{sample.nickname}</option>)}
            </select>
            <span className="actor-role">{actor?.role ? roleNames[actor.role] : '待分配'}</span>
          </div>
        </div>
      </header>
      <main className="main-content" key={current?.id}>
        {current?.id === 'dashboard' && <Dashboard api={api} onNew={beginSchedule} />}
        {current?.id === 'schedules' && <Schedules api={api} write={write} creation={creating}
          startCreation={() => setCreating(true)} closeCreation={() => setCreating(false)} />}
        {current?.id === 'people' && <People api={api} write={write} />}
        {current?.id === 'organization' && <Organization api={api} write={write} />}
        {current?.id === 'logs' && <Logs api={api} />}
        {current?.id === 'deliveries' && <Deliveries api={api} write={write} />}
        {!current && <>
          <PageHeader title={actor ? '等待角色分配' : '未找到模拟身份'} />
          <section className="panel empty">
            <p>{actor ? '此人员尚未分配小程序角色，分配后可进入授权页面。' : '请从顶部选择已有的模拟身份。'}</p>
          </section>
        </>}
      </main>
    </div>
    {notice && <div className="toast" role="status"><Icon name="check" size={18} />{notice}</div>}
    {reset && <Dialog title="重置样本" onClose={() => setReset(false)}>
      <EditForm onClose={() => setReset(false)} submitLabel="确认重置" onSubmit={async () => {
        await write(() => store.reset(), '已恢复初始样本')
        setReset(false)
      }}>
        <p className="wide reset-message">重置会清除当前浏览器在此地址保存的模拟改动，恢复任务提供的初始样本。</p>
      </EditForm>
    </Dialog>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
