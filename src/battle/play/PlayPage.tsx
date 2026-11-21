/** Пробная партия: выбор колод и соперника, загрузка карт, партия, «Сыграть ещё». */
import { useCallback, useEffect, useState } from 'react';
import type { BattleCard } from '../contract';
import { loadTestBook } from '../test-decks/load';
import { PlayBattle } from './PlayBattle';
import { PlaySetup, type PlayChoice } from './PlaySetup';

const CHOICE_KEY = 'binder:battle-choice';

function readChoice(): PlayChoice {
  try {
    const v = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? 'null') as PlayChoice | null;
    if (v && (v.decks?.p1 === 'A' || v.decks?.p1 === 'B') && (v.opponent === 'bot' || v.opponent === 'self')) return v;
  } catch {
    /* нет хранилища — выбор по умолчанию */
  }
  return { decks: { p1: 'A', p2: 'B' }, opponent: 'bot' };
}

export function PlayPage({ onDemo, onExit }: { onDemo(): void; onExit(): void }) {
  const [choice, setChoice] = useState<PlayChoice>(readChoice);
  const [playing, setPlaying] = useState(false);
  const [book, setBook] = useState<Map<string, BattleCard> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  const load = useCallback(() => {
    setError(null);
    loadTestBook().then(setBook, () => setError('Не удалось загрузить карты колод из TCGdex. Проверьте связь и попробуйте ещё раз.'));
  }, []);
  useEffect(load, [load]);

  if (playing && book) {
    return (
      <PlayBattle
        key={round}
        book={book}
        decks={choice.decks}
        opponent={choice.opponent}
        onChangeDecks={() => setPlaying(false)}
        onExit={onExit}
      />
    );
  }
  return (
    <PlaySetup
      initial={choice}
      loading={!book}
      error={error}
      onRetry={load}
      onDemo={onDemo}
      onExit={onExit}
      onStart={(c) => {
        setChoice(c);
        try {
          localStorage.setItem(CHOICE_KEY, JSON.stringify(c));
        } catch {
          /* выбор просто не запомнится */
        }
        setRound((r) => r + 1);
        setPlaying(true);
      }}
    />
  );
}
