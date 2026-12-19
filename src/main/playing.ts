/** Which videos are open in a player. They must not be deleted automatically. The same one can be open in two windows. */
export class Playing {
  private open = new Map<string, number>()

  set(id: string, playing: boolean): void {
    this.open.set(id, Math.max(0, (this.open.get(id) ?? 0) + (playing ? 1 : -1)))
  }

  has(id: string): boolean {
    return (this.open.get(id) ?? 0) > 0
  }
}
