import type { PageProps } from "../../app/page-props.ts";
import { displayTime } from "../../shared/lib/business-time.ts";
import "./dashboard.css";

const weekdays = new Intl.DateTimeFormat("zh-CN", {
  weekday: "long",
  timeZone: "Asia/Shanghai",
});

export function Dashboard({ api, actor }: PageProps) {
  const { today, boundUserCount, outingCount, trend } = api.dashboard().data;
  const weekday = weekdays.format(new Date(api.businessDate));
  const date = api.businessDate.slice(5).replace("-", " 月 ") + " 日";
  const metrics = [
    {
      label: "今日行程数",
      count: today.length,
      unit: "项",
      icon: "▤",
      accent: "blue",
    },
    {
      label: "本周外出数",
      count: outingCount,
      unit: "项",
      icon: "↗",
      accent: "green",
    },
    {
      label: "已绑定用户数",
      count: boundUserCount,
      unit: "人",
      icon: "♙",
      accent: "amber",
    },
  ];
  return (
    <div className="dashboard">
      <section className="dashboard-banner">
        <div>
          <p>{actor.company?.name} · 行程总览</p>
          <h1>行程工作台</h1>
          <p>查看今日安排、本周外出及人员绑定情况。</p>
        </div>
        <div className="dashboard-clock">
          <span>{weekday}</span>
          <strong>{date}</strong>
          <small>北京时间</small>
        </div>
      </section>
      <div className="metrics">
        {metrics.map(({ label, count, unit, icon, accent }) => (
          <section key={label} className="panel metric" aria-label={label}>
            <div>
              <h2>{label}</h2>
              <p>
                <strong>{count}</strong> <span>{unit}</span>
              </p>
            </div>
            <span className={`metric-icon ${accent}`} aria-hidden="true">
              {icon}
            </span>
          </section>
        ))}
      </div>

      <div className="dashboard-grid">
        <section className="panel trend-panel">
          <header className="panel-heading">
            <div>
              <h2>近七日行程趋势</h2>
              <p>
                {trend[0].date} 至 {api.businessDate}
              </p>
            </div>
            <span className="chart-legend">行程数</span>
          </header>
          <TrendChart trend={trend} />
        </section>
        <section className="panel agenda-panel">
          <header className="panel-heading">
            <div>
              <h2>今日安排</h2>
              <p>按开始时间排列</p>
            </div>
            <a className="text-link" href="#schedules">
              查看台账
            </a>
          </header>
          {!today.length && <p className="empty">今日暂无行程</p>}
          {today.length > 0 && (
            <ol className="agenda">
              {today.map((row) => (
                <li key={row.id}>
                  <time dateTime={row.startTime}>
                    {displayTime(row.startTime).slice(11, 16)}
                  </time>
                  <div>
                    <strong>{row.title}</strong>
                    <span>
                      {row.leaderName} · {row.location}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

function TrendChart({ trend }: { trend: { date: string; count: number }[] }) {
  const step = Math.ceil(Math.max(3, ...trend.map(({ count }) => count)) / 3);
  const ticks = [step * 3, step * 2, step, 0];
  return (
    <div className="trend-chart">
      <div className="chart-ticks" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick}>{tick}</span>
        ))}
      </div>
      <ol className="chart-series" aria-label="每日行程数">
        {trend.map(({ date, count }, index) => (
          <li
            key={date}
            className={index === trend.length - 1 ? "today-bar" : undefined}
          >
            <span className="chart-date">
              <time dateTime={date}>{date.slice(5).replace("-", "/")}</time>
            </span>
            <div className="chart-column">
              <div
                className="chart-value"
                style={{ height: `${(count / (step * 3)) * 100}%` }}
              >
                <span>{count}</span>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
