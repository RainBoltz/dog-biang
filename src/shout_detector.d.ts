export interface ShoutParams {
  shout_double_min_gap_s: number;
  shout_double_max_gap_s: number;
  shout_cooldown_s: number;
  calibration_shouts?: number;
}

export interface CalibrationEvent {
  phase: 'noise' | 'shout' | 'done';
  message?: string;
  count?: number;
  total?: number;
  ok?: boolean;
  peaks?: number[];
  noiseDb?: number;
  thresholdDb?: number;
}

export interface ShoutDetectorOptions {
  params?: Partial<ShoutParams>;
  /** 兩聲成立，開槍。 */
  onFire?: (e: { time: number; gap: number }) => void;
  /** 聽到一次起音。pending 為 true 表示這是第二聲的候選。 */
  onOnset?: (e: { time: number; db: number; pending: boolean }) => void;
  onLevel?: (db: number, thresholdDb: number) => void;
  onCalibration?: (e: CalibrationEvent) => void;
}

export class ShoutDetector {
  constructor(opts?: ShoutDetectorOptions);
  readonly supported: boolean;
  running: boolean;
  calibrated: boolean;
  mode: 'idle' | 'noise' | 'waitShout' | 'detect';
  noiseDb: number;
  thresholdDb: number;
  log?: unknown[];
  /** 必須在使用者點擊或觸控的處理函式裡呼叫。 */
  start(): Promise<boolean>;
  stop(): void;
  beginCalibration(): void;
  skipCalibration(): void;
  noteExternalFire(): void;
}
