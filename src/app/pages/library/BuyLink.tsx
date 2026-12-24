import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { buyCard, buyShop, findBuyLink, knownBuyUrl, searchUrl } from '@/lib/buy-link';
import type { CardView } from '@/lib/card-view';

/** Дольше этого страница карты не ждётся: открывается поиск магазина. */
const WAIT = 4000;

/**
 * Ссылка на страницу карты в магазине, в новой вкладке. Обычно её товар уже известен (список карт расширения);
 * если нет, он ищется, когда на карту навели или поставили фокус. Нажатие ждёт адрес, но не дольше WAIT
 * (потом браузер перестал бы считать открытие вкладки ответом на нажатие).
 */
export function BuyLink({ card: view, label, className, children }: { card: CardView; label: string; className?: string; children: ReactNode }) {
  const card = buyCard(view);
  const [found, setUrl] = useState<string | null>(null);
  const url = knownBuyUrl(view) ?? found;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const find = async (): Promise<string> => {
    const link = await findBuyLink(card).catch(() => null);
    const target = link?.url ?? searchUrl(card, null);
    if (mounted.current) setUrl(target);
    return target;
  };
  const prefetch = () => {
    if (url === null) void find();
  };

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (url !== null || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const late = new Promise<string>((resolve) => setTimeout(() => resolve(searchUrl(card, null)), WAIT));
    void Promise.race([find(), late]).then((target) => window.open(target, '_blank', 'noopener'));
  };

  return (
    <a
      href={url ?? searchUrl(card, null)}
      target="_blank"
      rel="noreferrer"
      className={className}
      aria-label={`${label}: купить на ${buyShop(card)}, откроется в новой вкладке`}
      title={`Купить на ${buyShop(card)}`}
      onPointerEnter={prefetch}
      onFocus={prefetch}
      onClick={onClick}
    >
      {children}
    </a>
  );
}
