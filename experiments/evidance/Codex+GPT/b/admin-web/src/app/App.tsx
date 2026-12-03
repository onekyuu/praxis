import { useEffect, useState, useSyncExternalStore } from "react";
import { createMockApi } from "../mock/api.ts";
import { SAMPLE_USERS } from "../mock/store.ts";
import type { MockStore } from "../mock/store.ts";
import {
  DEFAULT_BUSINESS_DATE,
  isBusinessDate,
} from "../shared/lib/business-time.ts";
import { Dialog } from "../shared/ui/Dialog.tsx";
import { routes } from "./routes.ts";
import "./app.css";

export function App({ store }: { store: MockStore }) {
  const [location, setLocation] = useState(window.location.href);
  const [notice, setNotice] = useState("");
  const [resetOpen, setResetOpen] = useState(false);
  const [viewRevision, setViewRevision] = useState(0);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useEffect(() => {
    function showLocation() {
      setNotice("");
      setLocation(window.location.href);
    }
    window.addEventListener("popstate", showLocation);
    window.addEventListener("hashchange", showLocation);
    return () => {
      window.removeEventListener("popstate", showLocation);
      window.removeEventListener("hashchange", showLocation);
    };
  }, []);

  const url = new URL(location);
  const requestedActorId = Number(url.searchParams.get("user") ?? 1);
  const actorSample = SAMPLE_USERS.find(({ id }) => id === requestedActorId);
  const businessDate = url.searchParams.get("date") ?? DEFAULT_BUSINESS_DATE;
  const demoError = !isBusinessDate(businessDate)
    ? "业务日期无效，请使用 YYYY-MM-DD 格式。"
    : "";
  const api =
    actorSample && !demoError && "state" in snapshot
      ? createMockApi(store, actorSample.id, businessDate, snapshot.state)
      : undefined;
  const actor = api?.identity().data;
  const allowedRoutes = actor?.role
    ? routes.filter(({ adminOnly }) => !adminOnly || actor.role === "admin")
    : [];
  const requestedPage = url.hash.slice(1);
  const activeRoute =
    allowedRoutes.find(({ id }) => id === requestedPage) ??
    (routes.some(({ id }) => id === requestedPage)
      ? undefined
      : allowedRoutes[0]);
  const Page = activeRoute?.Page;

  function switchUser(userId: string) {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("user", userId);
    window.history.pushState(null, "", nextUrl);
    setNotice("");
    setLocation(nextUrl.href);
  }

  const error =
    "error" in snapshot
      ? snapshot.error
      : demoError || (!actorSample ? "模拟用户不存在。" : "");
  const scopeLabel = actor?.company?.name ?? "演示工作区";
  const dateLabel = isBusinessDate(businessDate)
    ? `${businessDate} · 北京时间`
    : "业务日期无效";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="领导行程管理平台首页">
          <span className="brand-mark" aria-hidden="true">
            行
          </span>
          <span>
            <strong>领导行程管理</strong>
            <small>集团协同 · PC 管理端</small>
          </span>
        </a>
        <nav className="navigation" aria-label="业务导航">
          {allowedRoutes.map(({ id, label, icon }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={activeRoute?.id === id ? "page" : undefined}
            >
              <span className="nav-icon" aria-hidden="true">
                {icon}
              </span>
              {label}
            </a>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span>
            <i />
            本地模拟环境
          </span>
          <button type="button" onClick={() => setResetOpen(true)}>
            重置样本
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <nav className="breadcrumb" aria-label="面包屑">
            <a href="#">管理平台</a>
            <span aria-hidden="true">/</span>
            <strong>{activeRoute?.label ?? "访问状态"}</strong>
          </nav>
          <div className="top-tools">
            <span className="business-date">{dateLabel}</span>
            <label className="identity">
              <span className="avatar" aria-hidden="true">
                {actor?.nickname.slice(0, 1) ?? "演"}
              </span>
              <select
                aria-label="模拟身份"
                value={actorSample?.id ?? ""}
                onChange={(event) => switchUser(event.target.value)}
              >
                {!actorSample && (
                  <option value="" disabled>
                    请选择模拟身份
                  </option>
                )}
                {SAMPLE_USERS.map(({ id, nickname }) => (
                  <option key={id} value={id}>
                    {nickname}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>
        <main className="content">
          {notice && (
            <div className="notice success" role="status">
              {notice}
            </div>
          )}
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          {Page && api && actor && (
            <Page
              key={`${actor.id}:${actor.role}:${activeRoute.id}:${viewRevision}`}
              api={api}
              actor={actor}
              notify={setNotice}
            />
          )}
          {!Page && !error && (
            <section className="panel access-state">
              <h1>{actor?.role ? "当前身份无权访问此模块" : "角色待分配"}</h1>
              <p>
                {actor?.role
                  ? "请从左侧导航进入可访问的模块。"
                  : "请由所属单位管理员分配角色后再进入工作台。"}
              </p>
            </section>
          )}
          <footer className="workspace-footer">
            <span>{scopeLabel}</span>
            <span>领导行程管理平台</span>
          </footer>
        </main>
      </div>

      {resetOpen && (
        <Dialog
          title="重置模拟样本"
          submitLabel="确认重置"
          onClose={() => setResetOpen(false)}
          onSave={async () => {
            await store.reset();
            setViewRevision((revision) => revision + 1);
            setNotice("已恢复初始样本");
          }}
        >
          <p>清除当前浏览器保存的模拟编辑与推送结果，恢复初始样本。</p>
        </Dialog>
      )}
    </div>
  );
}
