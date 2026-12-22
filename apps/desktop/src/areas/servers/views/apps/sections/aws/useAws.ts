import type { Question } from "../../../../ui/confirm";
import { useActions } from "../../../../useServer";
import { useApp } from "../../useApp";

/** The changes of the app's AWS services. One runs at a time, since each writes the app's settings. */
export function useAws() {
  const { name, path, data } = useApp();
  const { run, isBusy } = useActions();
  const key = data("aws/change");
  const options = (label: string, done: string, confirm?: Question) => ({ label, done, confirm, refresh: [data("aws"), data("aws/doctor"), data("env"), "aws"] });

  return {
    name,
    busy: (): boolean => isBusy(key),
    set: (service: string, body: Record<string, unknown>, label: string, done: string, confirm?: Question): Promise<boolean> =>
      run(key, (api) => api.post(path("aws", ...service.split("/")), body), options(label, done, confirm)),
    unset: (service: string, label: string, done: string, confirm: Question, body?: Record<string, unknown>): Promise<boolean> =>
      run(key, (api) => api.delete(path("aws", service), body ? { body } : {}), options(label, done, confirm)),
  };
}
