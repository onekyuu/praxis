import { Dashboard } from "../pages/dashboard/Dashboard.tsx";
import { Deliveries } from "../pages/deliveries/Deliveries.tsx";
import { Directory } from "../pages/directory/Directory.tsx";
import { Logs } from "../pages/logs/Logs.tsx";
import { People } from "../pages/people/People.tsx";
import { Schedules } from "../pages/schedules/Schedules.tsx";

export const routes = [
  {
    id: "dashboard",
    label: "工作台",
    icon: "▦",
    adminOnly: true,
    Page: Dashboard,
  },
  {
    id: "schedules",
    label: "行程管理",
    icon: "▤",
    adminOnly: false,
    Page: Schedules,
  },
  {
    id: "people",
    label: "人员与角色",
    icon: "♙",
    adminOnly: true,
    Page: People,
  },
  {
    id: "directory",
    label: "单位与分类",
    icon: "▱",
    adminOnly: false,
    Page: Directory,
  },
  {
    id: "logs",
    label: "操作日志与变更",
    icon: "≡",
    adminOnly: false,
    Page: Logs,
  },
  {
    id: "deliveries",
    label: "服务号推送",
    icon: "◁",
    adminOnly: true,
    Page: Deliveries,
  },
];
