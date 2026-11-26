import { displayTime } from './format.ts'
import { Badge, Empty, PageHeading } from './ui.tsx'
import type { PageProps } from './ui.tsx'

const dayLabel = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
})

export function DashboardPage({ api, today }: PageProps) {
  const { todaySchedules, weeklyTrips, boundUsers, trend, todayRows } = api.dashboard()
  const categories = api.categories().data
  const maxCount = Math.max(4, ...trend.map(day => day.count))
  const scale = Math.ceil(maxCount / 4)
  const ticks = [scale * 4, scale * 3, scale * 2, scale, 0]
  const date = dayLabel.format(new Date(`${today}T12:00:00+08:00`))

  return <>
    <PageHeading title="工作台" description="查看行程安排与人员绑定概况。" />
    <section className="summary-banner" aria-label="当前工作范围">
      <div>
        <span className="banner-date">{date} · 北京时间</span>
        <h2>{api.actor.company?.name ?? '当前单位'}</h2>
        <p>{api.isGroupAdmin ? '集团管理视图' : '子公司管理视图'}</p>
      </div>
      <a className="banner-link" href="#schedules">查看行程台账 <span aria-hidden="true">→</span></a>
    </section>

    <section className="metrics" aria-label="关键指标">
      {[
        { label: '今日行程数', value: todaySchedules, note: '今日开始的已发布行程', icon: 'schedule', tone: 'blue' },
        { label: '本周外出数', value: weeklyTrips, note: '周一至周日的出差行程', icon: 'trip', tone: 'teal' },
        { label: '已绑定用户数', value: boundUsers, note: '已分配小程序角色的用户', icon: 'people', tone: 'indigo' },
      ].map(metric => <section className="metric" key={metric.label}>
        <span className={`metric-icon metric-icon--${metric.tone}`} aria-hidden="true"><i className={`glyph glyph--${metric.icon}`} /></span>
        <div><h2>{metric.label}</h2><strong>{metric.value}</strong><p>{metric.note}</p></div>
      </section>)}
    </section>

    <div className="dashboard-grid">
      <section className="panel trend-panel">
        <div className="panel-head dashboard-panel-head"><div><h2>近七日行程趋势</h2><p>按行程开始日期统计</p></div>
          <span className="chart-legend"><i aria-hidden="true" />行程数</span></div>
        <div className="chart" aria-label="近七日行程趋势">
          <div className="chart-ticks" aria-hidden="true">{ticks.map(value => <span key={value}>{value}</span>)}</div>
          <div className="chart-plot">
            {trend.map(day => <div className={`chart-column ${day.date === today ? 'current' : ''}`} key={day.date}
              role="img" aria-label={`${day.date}，${day.count} 条行程`}>
              <div className="chart-track">
                {day.count > 0 && <div className="chart-bar" style={{ height: `${day.count / ticks[0] * 100}%` }}><span>{day.count}</span></div>}
                {day.count === 0 && <span className="chart-zero">0</span>}
              </div>
              <span className="chart-date">{day.date.slice(5).replace('-', '/')}</span>
            </div>)}
          </div>
        </div>
      </section>

      <section className="panel agenda-panel">
        <div className="panel-head dashboard-panel-head"><div><h2>今日安排</h2><p>{today.replaceAll('-', '/')}</p></div><Badge>{todayRows.length} 条</Badge></div>
        {todayRows.length === 0 ? <Empty title="今天暂无行程" /> : <ol className="agenda-list">
          {[...todayRows].sort((left, right) => Date.parse(left.startTime) - Date.parse(right.startTime)).map(row => {
            const category = categories.find(item => item.id === row.categoryId)
            return <li key={row.id}>
              <time dateTime={row.startTime}>{displayTime(row.startTime).slice(11)}</time>
              <span className="agenda-dot" style={{ backgroundColor: category?.color }} />
              <div><strong>{row.title}</strong><p>{row.leaderName} · {row.companyName}</p></div>
              {category && <Badge tone="gray">{category.name}</Badge>}
            </li>
          })}
        </ol>}
        <a className="agenda-link" href={`#schedules?date=${today}`}>查看今日行程 <span aria-hidden="true">→</span></a>
      </section>
    </div>
  </>
}
