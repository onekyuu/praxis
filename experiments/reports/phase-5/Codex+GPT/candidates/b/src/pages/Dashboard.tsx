import type { MockApi } from '../mock/api.ts'
import { displayTime } from '../mock/time.ts'
import { Icon } from '../components/Icon.tsx'
import { CategoryLabel, PageHeader } from '../components/ui.tsx'

const headingDate = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'full', timeZone: 'Asia/Shanghai',
})

export function Dashboard({ api, onNew }: { api: MockApi; onNew: () => void }) {
  const { todaySchedules, weekTrips, boundUsers, trend, today, week } = api.dashboard().data
  const categories = api.categories().data
  const maximum = Math.max(3, ...trend.map(point => point.count))
  const step = Math.ceil(maximum / 3)
  const ceiling = step * 3
  const stats = [
    { name: '今日行程数', value: todaySchedules, unit: '项', icon: 'calendar', color: 'blue', note: '当天已发布行程' },
    { name: '本周外出数', value: weekTrips, unit: '项', icon: 'travel', color: 'cyan', note: `${week.startDate.slice(5)} 至 ${week.endDate.slice(5)}` },
    { name: '已绑定用户数', value: boundUsers, unit: '人', icon: 'people', color: 'teal', note: '已分配小程序角色' },
  ] as const
  return <>
    <PageHeader title="工作台" description={headingDate.format(new Date(api.date + 'T12:00:00+08:00'))}>
      {api.scheduleOptions().data.assignableLeaderIds.length > 0 &&
        <button className="button primary" onClick={onNew}><Icon name="plus" size={17} />新增行程</button>}
    </PageHeader>
    <div className="metrics">
      {stats.map(stat => <section key={stat.name} role="group" aria-label={stat.name} className="panel metric">
        <div>
          <p className="metric-label">{stat.name}</p>
          <div className="metric-value"><strong>{stat.value}</strong><span>{stat.unit}</span></div>
          <p className="metric-note">{stat.note}</p>
        </div>
        <span className={`metric-icon icon-${stat.color}`}><Icon name={stat.icon} size={23} /></span>
      </section>)}
    </div>
    <div className="dashboard-grid">
      <section className="panel trend-panel" aria-labelledby="trend-heading">
        <header className="panel-heading">
          <div><h2 id="trend-heading">近七日行程趋势</h2><p>按行程开始日期统计</p></div>
          <span className="chart-key"><span />已发布行程</span>
        </header>
        <div className="chart" aria-label="近七日每日行程数量">
          <div className="chart-grid" aria-hidden="true">
            {[ceiling, 2 * step, step, 0].map(value => <div key={value}><span>{value}</span></div>)}
          </div>
          <ol className="chart-columns">
            {trend.map(point => <li key={point.day} aria-label={`${point.day}，${point.count} 项行程`}>
              <div className="column-track">
                <div className={point.day === api.date ? 'column today' : 'column'}
                  style={{ height: point.count ? `${point.count / ceiling * 100}%` : 2 }}>
                  {point.count > 0 && <span>{point.count}</span>}
                </div>
              </div>
              <span className={point.day === api.date ? 'axis-day today' : 'axis-day'}>{point.day.slice(5).replace('-', '/')}</span>
            </li>)}
          </ol>
        </div>
      </section>
      <section className="panel today-panel">
        <header className="panel-heading">
          <div><h2>今日安排</h2><p>北京时间 UTC+8</p></div>
          <span className="count-badge">{today.length} 项</span>
        </header>
        <ul className="agenda">
          {today.toSorted((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime) || a.id - b.id).slice(0, 4).map(item => <li key={item.id}>
            <time dateTime={item.startTime}>{displayTime(item.startTime).slice(-5)}</time>
            <div><strong>{item.title}</strong><small>{item.leaderName} · {item.location}</small></div>
            <CategoryLabel category={categories.find(category => category.id === item.categoryId)} />
          </li>)}
        </ul>
        {!today.length && <p className="empty">当天暂无已发布行程</p>}
        <a className="panel-link" href="#schedules">查看行程台账 <Icon name="arrow" size={16} /></a>
      </section>
    </div>
    <section className="panel quick-links" aria-labelledby="quick-title">
      <header className="panel-heading"><h2 id="quick-title">快捷入口</h2></header>
      <div className="quick-grid">
        <a href="#people"><span className="quick-icon"><Icon name="people" /></span><span><strong>人员与角色</strong><small>查看人员并分配角色</small></span><Icon name="chevron" size={16} /></a>
        <a href="#organization"><span className="quick-icon"><Icon name="company" /></span><span><strong>单位与分类</strong><small>维护组织和行程分类</small></span><Icon name="chevron" size={16} /></a>
        <a href="#deliveries"><span className="quick-icon"><Icon name="send" /></span><span><strong>服务号推送管理</strong><small>查看每日总结发送结果</small></span><Icon name="chevron" size={16} /></a>
      </div>
    </section>
  </>
}
