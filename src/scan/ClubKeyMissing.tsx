import { useIsAdmin } from '@/lib/admin';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';

type Props = {
  uid: string;
  /** Документ config/deepseek не прочитался: нет связи, а не «ключа нет» */
  failed: boolean;
  onRetry: () => void;
  /** Страница «Админ»: во вкладке переход, из поп-апа — открыть вкладку */
  onOpenAdmin: () => void;
  variant?: 'panel' | 'page';
};

/**
 * Сканер без ключа DeepSeek клуба (src/lib/club-deepseek.ts). Свой ключ участник не вводит:
 * ключ добавляет админ, поэтому админу — кнопка на его страницу, остальным — кого попросить.
 */
export function ClubKeyMissing({ uid, failed, onRetry, onOpenAdmin, variant = 'panel' }: Props) {
  const admin = useIsAdmin(uid);

  if (failed) {
    return (
      <EmptyState
        variant={variant}
        tone="error"
        title="Не удалось получить ключ DeepSeek"
        action={
          <Button variant={variant === 'page' ? 'primary' : 'link'} onClick={onRetry}>
            Попробовать снова
          </Button>
        }
      >
        Ключ общий для клуба и лежит в облаке Binder. Проверь интернет и попробуй ещё раз.
      </EmptyState>
    );
  }

  return (
    <EmptyState
      variant={variant}
      title="Ключ DeepSeek не добавлен"
      action={
        admin ? (
          <Button variant={variant === 'page' ? 'primary' : 'link'} onClick={onOpenAdmin}>
            Добавить ключ
          </Button>
        ) : undefined
      }
    >
      {admin
        ? 'Карточки распознаёт модель DeepSeek на общем ключе клуба. Добавь его на странице «Админ», и сканер заработает у всех участников.'
        : 'Карточки распознаёт модель DeepSeek на общем ключе клуба. Попроси админа клуба его добавить.'}
    </EmptyState>
  );
}
