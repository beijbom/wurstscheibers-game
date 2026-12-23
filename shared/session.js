// A running game plus its recording. Every input goes through submit(), so
// every game is recorded no matter who is driving. The browser uses this for
// local play; an online server would run the same class as the referee.
import { SIM_VERSION, createState, step, hashState } from './sim.js';

export class GameSession {
  constructor({ config, players }) {
    this.state = createState(config);
    this.players = players; // [{ name, kind: 'human' | 'bot' }]
    this.inputs = [];       // [tick, playerIndex, action]
    this.pending = [];
  }

  submit(player, action) {
    if (!this.state.over) this.pending.push([player, action]);
  }

  tick() {
    if (this.state.over) return this.state;
    const actions = this.pending;
    this.pending = [];
    for (const [player, action] of actions) this.inputs.push([this.state.tick, player, action]);
    return step(this.state, actions);
  }

  toReplay() {
    return {
      simVersion: SIM_VERSION,
      config: { ...this.state.config },
      players: this.players,
      inputs: this.inputs,
      ticks: this.state.tick,
      hash: hashState(this.state),
    };
  }
}
