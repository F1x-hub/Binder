/**
 * Цвета боя. Не зависят от темы приложения: у боя свой вид, одинаковый во всех темах.
 * Цвета интерфейса — в `src/battle/hud/battle-tokens.css` (`--battle-*`), здесь — то,
 * что нужно сцене (WebGL не читает CSS-переменные).
 */
import type { EnergyType } from '../contract';

/** Цвет типа энергии: точки энергии, частицы атак, вспышки. */
export const ENERGY_COLOR: Record<EnergyType, string> = {
  Grass: '#5cc24b',
  Fire: '#ff6a2b',
  Water: '#3c9cf0',
  Lightning: '#f7cd34',
  Psychic: '#b061e0',
  Fighting: '#d07a3c',
  Darkness: '#6b6f86',
  Metal: '#a9b3c1',
  Dragon: '#d2a82c',
  Fairy: '#ee86c1',
  Colorless: '#eceff4',
};

/** Русское имя типа энергии для подсказок и скринридера. */
export const ENERGY_NAME_RU: Record<EnergyType, string> = {
  Grass: 'трава',
  Fire: 'огонь',
  Water: 'вода',
  Lightning: 'молния',
  Psychic: 'психика',
  Fighting: 'борьба',
  Darkness: 'тьма',
  Metal: 'металл',
  Dragon: 'дракон',
  Fairy: 'фея',
  Colorless: 'любая',
};

export const SCENE_COLORS = {
  background: '#04060a',
  matBase: '#13203a',
  matLine: 'rgba(170, 196, 235, 0.22)',
  matLabel: 'rgba(196, 210, 232, 0.62)',
  rim: '#07090e',
  cardEdge: '#c9ced8',
  keyLight: '#ffe4c4',
  fillLight: '#5d7bb0',
  glowMine: '#ff9a3c',
  glowTurn: '#4fa3ff',
  prizeGlow: '#ffd36b',
} as const;
