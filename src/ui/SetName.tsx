import { useEffect, useState } from 'react';
import { setNames, type SetRef } from '@/lib/set-names';
import { liveSetName, needsLiveSetName } from '@/lib/set-names-live';

type Props = {
  of: SetRef;
  /** both — «Mirage Forest (まぼろしの森)»; primary — только главное имя, второе в подсказке */
  show?: 'both' | 'primary';
  className?: string;
};

/** Имя сета: английское главным, оригинальное вторым, с атрибутом lang (src/lib/set-names.ts). */
export function SetName({ of, show = 'both', className }: Props) {
  const names = setNames(of);
  return (
    <span className={className} lang={names.lang} title={show === 'primary' ? (names.secondary ?? undefined) : undefined}>
      {names.primary}
      {show === 'both' && names.secondary && (
        <>
          {' ('}
          <span lang={names.secondaryLang}>{names.secondary}</span>)
        </>
      )}
    </span>
  );
}

/**
 * Сет варианта сканера: у карт альбома имя нового сета приносит useCardViews, а здесь его спрашивает
 * сам компонент, если в таблице его нет.
 */
export function LiveSetName({ of, ...props }: Props) {
  const [found, setFound] = useState<{ key: string; name: string | null } | null>(null);
  const key = `${of.catalog ?? ''}:${of.lang}:${of.setId}:${of.setName}`;
  const unknown = needsLiveSetName(of);
  useEffect(() => {
    if (!unknown) return;
    let active = true;
    void liveSetName(of).then((name) => {
      if (active) setFound({ key, name });
    });
    return () => {
      active = false;
    };
    // of новый при каждой отрисовке, сет в нём называет key
  }, [key, unknown]);
  return <SetName {...props} of={found?.key === key ? { ...of, setEnglish: found.name } : of} />;
}
