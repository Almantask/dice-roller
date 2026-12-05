import { EN, type MessageKey } from '../i18n/en';
import type { RollRecord } from '../types';

const STORAGE_KEY = 'zemaiciu_kauliukai_chronicle_v1';
const MAX_STORED_RECORDS = 200;

export interface SessionHistoryStats {
  totalCasts: number;
  nat20Count: number;
  nat1Count: number;
  d20Mean: number | null;
  highestTotal: number | null;
}

type HistoryListener = (records: readonly RollRecord[]) => void;

export class RollHistoryStore {
  private records: RollRecord[] = [];
  private nextRollNumber = 1;
  private listeners = new Set<HistoryListener>();
  private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

  constructor(customStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
    if (customStorage) {
      this.storage = customStorage;
    } else if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      try {
        this.storage = globalThis.localStorage;
      } catch {
        this.storage = null;
      }
    } else {
      this.storage = null;
    }
    this.load();
  }

  private load(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { records?: RollRecord[]; nextRollNumber?: number };
      if (Array.isArray(parsed.records)) {
        this.records = parsed.records.slice(0, MAX_STORED_RECORDS);
      }
      if (typeof parsed.nextRollNumber === 'number' && parsed.nextRollNumber > 0) {
        this.nextRollNumber = parsed.nextRollNumber;
      } else if (this.records.length > 0) {
        const maxNum = Math.max(...this.records.map((r) => r.rollNumber || 0));
        this.nextRollNumber = maxNum + 1;
      }
    } catch {
      this.records = [];
      this.nextRollNumber = 1;
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          records: this.records,
          nextRollNumber: this.nextRollNumber,
        })
      );
    } catch {
      // Ignore quota errors gracefully
    }
  }

  public allocateRollNumber(): number {
    const num = this.nextRollNumber;
    this.nextRollNumber += 1;
    return num;
  }

  public addRecord(record: RollRecord): void {
    this.records.unshift(record);
    if (this.records.length > MAX_STORED_RECORDS) {
      this.records.length = MAX_STORED_RECORDS;
    }
    if (record.rollNumber >= this.nextRollNumber) {
      this.nextRollNumber = record.rollNumber + 1;
    }
    this.save();
    this.notify();
  }

  public getRecords(): readonly RollRecord[] {
    return this.records;
  }

  public clear(): void {
    this.records = [];
    this.nextRollNumber = 1;
    if (this.storage) {
      try {
        this.storage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
    this.notify();
  }

  public subscribe(listener: HistoryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.records);
    }
  }

  public getStats(): SessionHistoryStats {
    let nat20Count = 0;
    let nat1Count = 0;
    let d20Sum = 0;
    let d20Count = 0;
    let highestTotal: number | null = null;

    for (const rec of this.records) {
      if (rec.hasNat20) nat20Count += 1;
      if (rec.hasNat1) nat1Count += 1;
      if (highestTotal === null || rec.total > highestTotal) {
        highestTotal = rec.total;
      }
      for (const dr of rec.diceResults) {
        if (dr.kind === 'd20' && !dr.dropped) {
          d20Sum += dr.rawValue;
          d20Count += 1;
        }
      }
    }

    return {
      totalCasts: this.records.length,
      nat20Count,
      nat1Count,
      d20Mean: d20Count > 0 ? Number((d20Sum / d20Count).toFixed(2)) : null,
      highestTotal,
    };
  }

  /** Markdown table of the history; `translate` picks the language (English by default). */
  public exportAsMarkdown(translate: (key: MessageKey) => string = (key) => EN[key], locale?: string): string {
    const tr = translate;
    const lines = [
      `# ${tr('md.title')}`,
      '',
      `| # | ${tr('md.colTime')} | ${tr('md.colMethod')} | ${tr('md.colFormula')} | ${tr('md.colBreakdown')} | ${tr('md.colTotal')} | ${tr('md.colDigest')} |`,
      '|---:|:---|:---|:---|:---|---:|:---|',
    ];
    for (const rec of this.records) {
      const timeStr = new Date(rec.timestamp).toLocaleTimeString(locale ?? []);
      const breakdown = rec.groups
        .map(
          (g) =>
            `${g.dieType}: [${g.values
              .map((v) => (v.dropped ? `~~${v.label}~~` : v.label))
              .join(', ')}]`
        )
        .join(' · ');
      lines.push(
        `| ${rec.rollNumber} | ${timeStr} | ${tr(`method.${rec.castMethod}`)} | \`${rec.formula}\` | ${breakdown} | **${rec.total}** | \`${rec.batchDigestHex}\` |`
      );
    }
    return lines.join('\n');
  }
}
