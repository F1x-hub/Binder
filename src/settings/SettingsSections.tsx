import type { User } from 'firebase/auth/web-extension';
import { useId, type ReactNode } from 'react';
import { Link } from 'wouter';
import { invitesLeftLabel } from '@/lib/format';
import type { Member } from '@/lib/membership';
import { DeepseekKeyField } from '@/scan/DeepseekKeyField';
import { PhotoStoreField } from '@/settings/PhotoStoreField';
import { UpdatesField } from '@/settings/UpdatesField';
import { memberSinceLabel } from '@/settings/account';
import type { ThemeId } from '@/theme/themes';
import { Avatar } from '@/ui/Avatar';
import { Button } from '@/ui/Button';
import { ThemePicker } from '@/ui/ThemePicker';
import styles from './SettingsSections.module.css';

/**
 * Где показаны настройки. popup — узкая колонка поп-апа по макету PopupSettings;
 * page — страница вкладки: в строке заголовок с пояснением слева и поля справа.
 */
export type SettingsLayout = 'popup' | 'page';

const PHOTO_NOTE = 'Своё фото карты можно хранить в своём Google Drive и показывать в альбоме вместо официального скана. Облако Binder появится позже.';

const UPDATES_NOTE = 'Новые версии ставит Extension Hub: он скачивает релиз, проверяет подпись и заменяет папку расширения. Binder перезапускается, когда ты ничем в нём не занят.';

type SectionsProps = {
  layout: SettingsLayout;
  theme: ThemeId;
  onTheme: (id: ThemeId) => void;
};

/**
 * Ключ DeepSeek, тема и «Мои фото карточек»: одни и те же в поп-апе и во вкладке.
 * Ключи JustTCG общие для клуба, их добавляет админ на своей странице (src/app/pages/AdminPage.tsx).
 */
export function SettingsSections({ layout, theme, onTheme }: SectionsProps) {
  const themeTitle = useId();
  const photosTitle = useId();
  const updatesTitle = useId();

  const keys = <DeepseekKeyField />;
  // Версия, Extension Hub, «Проверить», «Обновить», автообновление, «Скопировать отчёт»
  const updates = <UpdatesField labelledBy={updatesTitle} compact={layout === 'popup'} />;
  const themes = <ThemePicker value={theme} onChange={onTheme} labelledBy={themeTitle} />;
  // Не хранить или Google Drive; облако Binder приглушено с пометкой «скоро»
  const photos = <PhotoStoreField labelledBy={photosTitle} compact={layout === 'popup'} />;

  if (layout === 'popup') {
    return (
      <>
        {keys}
        <section className={styles.section}>
          <h2 id={themeTitle} className={styles.title}>
            Тема
          </h2>
          {themes}
        </section>
        <section className={styles.photos}>
          <h2 id={photosTitle} className={styles.title}>
            Мои фото карточек
          </h2>
          {photos}
        </section>
        <section className={styles.section}>
          <h2 id={updatesTitle} className={styles.title}>
            Обновления
          </h2>
          {updates}
        </section>
      </>
    );
  }

  return (
    <div className={styles.panel}>
      <PageRow title="Ключ DeepSeek" text="DeepSeek распознаёт карты на фото и оценивает их состояние. Ключи для цен JustTCG общие для клуба, их добавляет админ.">
        {keys}
      </PageRow>
      <PageRow title="Тема" titleId={themeTitle} text="Меняется сразу и во вкладке, и в поп-апе.">
        {themes}
      </PageRow>
      <PageRow title="Мои фото карточек" titleId={photosTitle} text={PHOTO_NOTE}>
        {photos}
      </PageRow>
      <PageRow title="Обновления" titleId={updatesTitle} text={UPDATES_NOTE}>
        {updates}
      </PageRow>
    </div>
  );
}

type PageRowProps = { title: string; titleId?: string; text: string; children: ReactNode };

function PageRow({ title, titleId, text, children }: PageRowProps) {
  const ownId = useId();
  const id = titleId ?? ownId;
  return (
    <section className={styles.row} aria-labelledby={id}>
      <div className={styles.rowHead}>
        <h2 id={id} className={styles.rowTitle}>
          {title}
        </h2>
        <p className={styles.rowText}>{text}</p>
      </div>
      <div className={styles.rowBody}>{children}</div>
    </section>
  );
}

type AccountProps = {
  layout: SettingsLayout;
  user: User;
  member: Member;
  onSignOut: () => void;
};

/** Аккаунт: в поп-апе строка в подвале, во вкладке отдельная панель. */
export function AccountSummary({ layout, user, member, onSignOut }: AccountProps) {
  const titleId = useId();
  const email = user.email ?? 'Без почты';
  // Имя и фото — из документа участника: их меняют в профиле. photoURL null — «без фото», тогда буква имени
  const name = member.displayName || user.displayName || email;

  if (layout === 'popup') {
    return (
      <>
        <Avatar src={member.photoURL} name={name} size={36} />
        <div className={styles.account}>
          <span className={styles.accountName}>{email}</span>
          <span className={styles.accountNote}>{invitesLeftLabel(member.invitesLeft)}</span>
        </div>
        <Button variant="link" className={styles.signOut} onClick={onSignOut}>
          Выйти
        </Button>
      </>
    );
  }

  const since = memberSinceLabel(member.joinedAt?.toDate());
  return (
    <section className={styles.accountPanel} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.rowTitle}>
        Аккаунт
      </h2>
      <div className={styles.person}>
        <Avatar src={member.photoURL} name={name} size={56} />
        <div className={styles.account}>
          <span className={styles.personName}>{name}</span>
          <span className={styles.personEmail}>{email}</span>
        </div>
      </div>
      <ul className={styles.facts}>
        {since && <li>{since}</li>}
        <li>
          <span>{invitesLeftLabel(member.invitesLeft)}</span>
          <Link href="/friends" className={styles.factLink}>
            Пригласить
          </Link>
        </li>
      </ul>
      <Button variant="link" className={styles.signOutPage} onClick={onSignOut}>
        Выйти из Binder
      </Button>
      <p className={styles.note}>Ключи и тема останутся в этом браузере. Вход снова — через тот же Google-аккаунт Chrome.</p>
    </section>
  );
}
