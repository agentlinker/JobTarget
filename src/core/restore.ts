export interface DataCounts {
  tailoredResumes: number; jobs: number; goals: number; plans: number; materials: number; attempts: number; conversations: number; messages: number;
}
export interface RestorePreview {
  token: string; filename: string; schemaVersion: number; backup: DataCounts; current: DataCounts;
  goalNames: string[]; runningRuns: number;
}
export interface RestoreResult { safetyBackup: string; cleanupWarning?: string }
