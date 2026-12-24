/**
 * Счётчик перемен хранилища, которое живёт в памяти вкладки: что-то поменялось — экраны, которые по нему рисуют,
 * рисуют заново (useSyncExternalStore(signal.subscribe, signal.now)).
 */
export class Signal {
  private version = 0;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly now = (): number => this.version;

  readonly changed = (): void => {
    this.version++;
    for (const listener of this.listeners) listener();
  };
}
