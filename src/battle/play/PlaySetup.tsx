/**
 * Выбор перед партией: какой колодой играешь (вторая достаётся сопернику) и кто соперник —
 * бот или ты сам за обоих. Карты колод грузятся заранее: на столе сразу настоящие сканы.
 */
import { useState } from 'react';
import type { PlayerId } from '../contract';
import { TEST_DECKS, type TestDeckId } from '../test-decks/decks';
import type { Opponent } from './session';
import styles from './PlaySetup.module.css';

export interface PlayChoice {
  decks: Record<PlayerId, TestDeckId>;
  opponent: Opponent;
}

export function PlaySetup({
  initial,
  loading,
  error,
  onStart,
  onRetry,
  onDemo,
  onExit,
}: {
  initial: PlayChoice;
  loading: boolean;
  error: string | null;
  onStart(choice: PlayChoice): void;
  onRetry(): void;
  onDemo(): void;
  onExit(): void;
}) {
  const [mine, setMine] = useState<TestDeckId>(initial.decks.p1);
  const [opponent, setOpponent] = useState<Opponent>(initial.opponent);
  const theirs: TestDeckId = mine === 'A' ? 'B' : 'A';

  return (
    <div className={styles.screen}>
      <div className={styles.card}>
        <h1 className={styles.title}>Пробная партия</h1>
        <p className={styles.lead}>Две готовые колоды из настоящих карт. Правила считает движок, эффекты, которые он не понял, делаются руками.</p>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Колоды</legend>
          <div className={styles.options}>
            {(['A', 'B'] as const).map((id) => {
              const other = id === 'A' ? 'B' : 'A';
              return (
                <label key={id} className={styles.option} data-checked={mine === id || undefined}>
                  <input type="radio" name="deck" checked={mine === id} onChange={() => setMine(id)} />
                  <span className={styles.optionTitle}>
                    «{TEST_DECKS[id].name}» против «{TEST_DECKS[other].name}»
                  </span>
                  <span className={styles.optionText}>
                    Ты: {TEST_DECKS[id].summary}. Соперник: {TEST_DECKS[other].summary}.
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset className={styles.group}>
          <legend className={styles.legend}>Соперник</legend>
          <div className={styles.options}>
            <label className={styles.option} data-checked={opponent === 'bot' || undefined}>
              <input type="radio" name="opponent" checked={opponent === 'bot'} onChange={() => setOpponent('bot')} />
              <span className={styles.optionTitle}>Бот</span>
              <span className={styles.optionText}>Ходит сам, с паузой, чтобы были видны анимации. Его рука скрыта.</span>
            </label>
            <label className={styles.option} data-checked={opponent === 'self' || undefined}>
              <input type="radio" name="opponent" checked={opponent === 'self'} onChange={() => setOpponent('self')} />
              <span className={styles.optionTitle}>Управляю сам</span>
              <span className={styles.optionText}>Ходы соперника тоже делаешь ты, со своей стороны стола; рука того, кто ходит, — внизу и открыта.</span>
            </label>
          </div>
        </fieldset>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          {error ? (
            <button type="button" className={styles.primary} onClick={onRetry}>
              Загрузить снова
            </button>
          ) : (
            <button
              type="button"
              className={styles.primary}
              disabled={loading}
              onClick={() => onStart({ decks: { p1: mine, p2: theirs }, opponent })}
            >
              {loading ? 'Загружаю карты…' : 'Начать партию'}
            </button>
          )}
          <button type="button" className={styles.secondary} onClick={onDemo}>
            Демо по сценарию
          </button>
          <button type="button" className={styles.secondary} onClick={onExit}>
            На главную
          </button>
        </div>
      </div>
    </div>
  );
}
