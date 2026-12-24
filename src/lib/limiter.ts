/** Не больше max задач сразу, остальные ждут по очереди: лавина запросов иначе душит сама себя. first — ждать впереди всех. */
export function limiter(max: number): <T>(task: () => Promise<T>, first?: boolean) => Promise<T> {
  let running = 0;
  const queue: Array<() => void> = [];
  return async (task, first = false) => {
    if (running >= max) await new Promise<void>((resolve) => (first ? queue.unshift(resolve) : queue.push(resolve)));
    else running++;
    try {
      return await task();
    } finally {
      const next = queue.shift();
      if (next) next();
      else running--;
    }
  };
}
