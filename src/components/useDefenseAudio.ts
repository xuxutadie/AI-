import { useEffect, useState } from 'react';
import { SHOT_TIME, type DefenseRound } from './defenseRound';

// cues.wav 是一条原声音效合集，每项依次为起点和时长（秒）。
const clips = {
  select: [0, 0.12],
  launch: [0.12, 0.45],
  hit: [0.57, 0.25],
  clear: [0.82, 0.41],
  wrong: [1.23, 0.42],
  level: [1.65, 0.83],
  wave: [2.48, 0.64],
  won: [3.12, 1.34],
  lost: [4.46, 1.3],
} as const;

type Channel = 'music' | 'effects';
const files = { music: '/game/night-watch.mp3', effects: '/game/cues.wav' };

function enabled(channel: Channel) {
  try {
    return localStorage.getItem('defense_' + channel) !== 'off';
  } catch {
    return true;
  }
}

class DefenseAudio {
  preferences = { music: enabled('music'), effects: enabled('effects') };
  private context?: AudioContext;
  private buffers: Partial<Record<Channel, Promise<AudioBuffer>>> = {};
  private song?: AudioBufferSourceNode;
  private songOffset = 0;
  private songStarted = 0;
  private effects = new Set<AudioBufferSourceNode>();
  private generation = 0;
  private phase?: DefenseRound['phase'];

  // 从模式切换或触摸事件中启动音频，浏览器未授权时答题仍可正常进行。
  private unlock() {
    if (!this.preferences.music && !this.preferences.effects) return;
    if (!this.context) {
      try {
        this.context = new AudioContext();
      } catch {
        return;
      }
    }
    if (this.context.state !== 'running') void this.context.resume().catch(() => {});
  }

  private load(channel: Channel, context: AudioContext) {
    return this.buffers[channel] ??= fetch(files[channel])
      .then(response => {
        if (!response.ok) throw new Error('音频资源加载失败');
        return response.arrayBuffer();
      })
      .then(data => context.decodeAudioData(data))
      .catch(error => {
        delete this.buffers[channel];
        throw error;
      });
  }

  private syncMusic() {
    const context = this.context;
    if (!context) return;
    if (!this.preferences.music || this.phase !== 'active' || document.hidden) {
      if (this.song) {
        this.songOffset += context.currentTime - this.songStarted;
        this.song.stop();
        this.song = undefined;
      }
      return;
    }
    if (this.song) return;
    void this.load('music', context).then(buffer => {
      // 等待解码期间，用户可能已经切回普通模式或关闭了音乐。
      if (this.context !== context || this.song || !this.preferences.music || this.phase !== 'active' || document.hidden) return;
      const source = context.createBufferSource();
      const gain = context.createGain();
      gain.gain.value = 0.3;
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain).connect(context.destination);
      this.songStarted = context.currentTime;
      source.start(0, this.songOffset % buffer.duration);
      this.song = source;
    }).catch(() => {});
  }

  private cue(name: keyof typeof clips, delay = 0) {
    const context = this.context;
    if (!context || !this.preferences.effects || document.hidden) return;
    const generation = this.generation;
    const when = context.currentTime + delay;
    void this.load('effects', context).then(buffer => {
      if (generation !== this.generation || context !== this.context || document.hidden) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const [offset, duration] = clips[name];
      source.start(when, offset, duration);
      this.effects.add(source);
      source.onended = () => this.effects.delete(source);
    }).catch(() => {});
  }

  private stopEffects() {
    this.generation++;
    this.effects.forEach(source => source.stop());
    this.effects.clear();
  }

  select() {
    if (this.phase !== 'active') return;
    this.unlock();
    this.cue('select');
  }

  toggle(channel: Channel) {
    const value = !this.preferences[channel];
    this.preferences = { ...this.preferences, [channel]: value };
    try {
      localStorage.setItem('defense_' + channel, value ? 'on' : 'off');
    } catch {
      // 存储受限时，本次练习中仍可使用开关。
    }
    if (value) this.unlock();
    if (channel === 'music') this.syncMusic();
    else if (value) this.select();
    else this.stopEffects();
  }

  update(previous: DefenseRound | null, next: DefenseRound | null) {
    if (previous === next) return;
    this.phase = next?.phase;
    if (previous?.phase !== next?.phase) {
      this.stopEffects();
      if (next?.phase === 'active') {
        this.unlock();
        if (this.context && this.preferences.effects) void this.load('effects', this.context).catch(() => {});
      }
      this.syncMusic();
    }
    if (next?.phase === 'lost') {
      this.cue('lost');
      return;
    }
    if (previous?.phase !== 'active' || !next || next.phase === 'paused') return;
    this.unlock();
    if (next.correct > previous.correct) {
      this.cue('launch');
      // 与炮弹在 CSS 动画 74% 处碰到目标的时刻同步。
      this.cue(next.shot?.lethal ? 'clear' : 'hit', SHOT_TIME * 0.74 / 1000);
      if (next.phase !== 'won') {
        if (next.level > previous.level) this.cue('level', 0.4);
        if (next.zombies.length > previous.zombies.length) this.cue('wave', 0.48);
      }
    } else {
      this.cue('wrong');
    }
    if (next.phase === 'won') this.cue('won', 0.43);
  }

  visibilityChanged = () => {
    if (document.hidden) this.stopEffects();
    else if (this.phase === 'active') this.unlock();
    this.syncMusic();
  };

  dispose() {
    const context = this.context;
    if (!context) return;
    this.context = undefined;
    this.song?.stop();
    this.song = undefined;
    this.buffers = {};
    // 最后一题提交后很快进入成绩页，允许已经播放的通关乐句自然结束。
    if (this.phase === 'won' && this.effects.size) {
      window.setTimeout(() => void context.close(), 1500);
    } else {
      this.stopEffects();
      void context.close();
    }
  }
}

export function useDefenseAudio() {
  const [audio] = useState(() => new DefenseAudio());
  const [preferences, setPreferences] = useState(audio.preferences);
  useEffect(() => {
    document.addEventListener('visibilitychange', audio.visibilityChanged);
    return () => {
      document.removeEventListener('visibilitychange', audio.visibilityChanged);
      audio.dispose();
    };
  }, [audio]);

  const toggle = (channel: Channel) => {
    audio.toggle(channel);
    setPreferences(audio.preferences);
  };
  return {
    audio,
    controls: { ...preferences, toggleMusic: () => toggle('music'), toggleEffects: () => toggle('effects') },
  };
}
