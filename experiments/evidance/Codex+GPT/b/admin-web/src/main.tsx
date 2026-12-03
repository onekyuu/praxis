import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { createMockStore, MOCK_STORAGE_KEY } from "./mock/store.ts";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("缺少应用挂载节点");

const store = createMockStore(
  {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  },
  (callback) => {
    if (!navigator.locks)
      return Promise.reject(
        new Error("当前环境无法安全写入，请从本地预览地址打开应用"),
      );
    return navigator.locks.request(MOCK_STORAGE_KEY, callback);
  },
);
window.addEventListener("storage", (event) => {
  if (event.key === MOCK_STORAGE_KEY || event.key === null) store.notify();
});
createRoot(root).render(<App store={store} />);
