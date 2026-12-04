import { beijingTime, dayOfWeek } from '../mock/dates.ts'
import { isGroupAdmin } from '../mock/permissions.ts'
import type { MockApi } from '../mock/api.ts'
import type { User } from '../mock/types.ts'
import { Empty, Icon, ReadError } from '../ui.tsx'
import type { IconName } from '../ui.tsx'

export function Dashboard({ api, actor }: { api: MockApi, actor: User }) {
  const response = api.dashboard()
  if (!response.data) return <ReadError response={response} />
  const { todayCount, tripCount, boundUsers, weekStart, weekEnd, trend, current } = response.data
  const categories = api.listCategories().data ?? []
  const peak = Math.max(...trend.map(day => day.count))
  const interval = Math.max(1, Math.ceil(peak / 3))
  const max = interval * 3
  const range = `${trend[0].day.slice(5).replace('-', '/')} – ${api.today.slice(5).replace('-', '/')}`
  const stats: { label: string, count: number | null, hint: string, icon: IconName }[] = [
    { label: '今日行程数', count: todayCount, hint: '当天已发布行程', icon: 'calendar' },
    { label: '本周外出数', count: tripCount, hint: `${weekStart.slice(5)} 至 ${weekEnd.slice(5)} · 出差`, icon: 'briefcase' },
    { label: '已绑定用户数', count: boundUsers, hint: boundUsers === null ? '仅管理员可查看'
      : isGroupAdmin(actor) ? '集团范围 · 已分配角色' : `${actor.company?.name ?? '本单位'} · 已分配角色`, icon: 'users' },
  ]
  return <>
    <header className="board-hero">
      <div className="board-intro">
        <h1>行程工作台</h1>
        <p>行程范围 · {actor.role === 'minister' ? actor.company?.name : '集团及全部子公司'}</p>
      </div>
      <div className="business-day">
        <span><Icon name="calendar" size={16} /> 业务日期 · 北京时间</span>
        <strong>{api.today.replaceAll('-', '.')}</strong>
        <span>{dayOfWeek(api.today)}</span>
      </div>
    </header>
    <section className="metrics" aria-label="工作台指标">
      {stats.map(stat => <article key={stat.label} className="metric">
        <div className="metric-label"><h2>{stat.label}</h2><span className="metric-icon"><Icon name={stat.icon} size={21} /></span></div>
        <strong>{stat.count ?? '—'}</strong>
        <small>{stat.hint}</small>
      </article>)}
    </section>
    <div className="overview">
      <section className="panel trend">
        <div className="panel-heading">
          <div><h2>近七日行程趋势</h2><p>按日统计已发布行程</p></div>
          <span className="date-range">{range}</span>
        </div>
        <div className="chart" aria-label="近七日行程趋势">
          <div className="chart-axis" aria-hidden="true">{[max, interval * 2, interval, 0].map(tick => <span key={tick}>{tick}</span>)}</div>
          <div className="chart-body">
            <div className="chart-grid" aria-hidden="true"><i /><i /><i /><i /></div>
            <ol className="chart-bars">
              {trend.map(({ day, count }) => <li key={day}>
                <div className="bar-track" title={`${day} · ${count} 条行程`}>
                  <span className={`bar${day === api.today ? ' bar-today' : ''}`} style={{ height: `${count / max * 100}%` }}>
                    <b>{count}</b>
                  </span>
                </div>
                <time dateTime={day}>{day.slice(5).replace('-', '/')}</time>
              </li>)}
            </ol>
          </div>
        </div>
      </section>
      <section className="panel today-list">
        <div className="panel-heading">
          <h2>今日安排 <span className="count">{todayCount}</span></h2>
        </div>
        {current.length ? <ul>
          {current.slice(0, 5).map(item => <li key={item.id}>
            <a href={`#schedules/${item.id}`}>
              <time dateTime={item.startTime}>{beijingTime(item.startTime).slice(11, 16)}</time>
              <div><strong>{item.title}</strong><small>{item.leaderName ?? `#${item.leaderId}`} · {item.companyName}</small></div>
              <span className="agenda-category">{categories.find(row => row.id === item.categoryId)?.name ?? '未分类'}</span>
            </a>
          </li>)}
        </ul> : <Empty>今日暂无行程</Empty>}
        <a className="panel-link" href="#schedules">查看行程台账 <Icon name="arrow" size={16} /></a>
      </section>
    </div>
  </>
}
