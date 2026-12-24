/** Наблюдатель на каждый запас вокруг экрана один: карт в альбоме сотни, у каждой свой был бы лишним. */
type Watch = { io: IntersectionObserver; waiting: Map<Element, () => void> };
const watches = new Map<number, Watch>();

function watchFor(margin: number): Watch {
  const known = watches.get(margin);
  if (known) return known;
  const waiting = new Map<Element, () => void>();
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const seen = waiting.get(entry.target);
        io.unobserve(entry.target);
        waiting.delete(entry.target);
        seen?.();
      }
    },
    // scrollMargin — тот же запас внутри прокручиваемых окон (выбор витрины)
    { rootMargin: `${margin}px`, scrollMargin: `${margin}px` },
  );
  const watch = { io, waiting };
  watches.set(margin, watch);
  return watch;
}

/** Один раз сообщает, что элемент подошёл к экрану ближе чем на margin пикселей. Ответ — отмена. */
export function watchSeen(element: Element, margin: number, seen: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    seen();
    return () => undefined;
  }
  const { io, waiting } = watchFor(margin);
  waiting.set(element, seen);
  io.observe(element);
  return () => {
    io.unobserve(element);
    waiting.delete(element);
  };
}
