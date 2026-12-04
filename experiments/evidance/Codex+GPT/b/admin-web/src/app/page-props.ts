import type { MockApi } from "../mock/api.ts";
import type { User } from "../mock/contracts.ts";

export interface PageProps {
  api: MockApi;
  actor: User;
  notify: (message: string) => void;
}
