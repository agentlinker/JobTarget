export type MaterialKind = 'jd' | 'resume' | 'background' | 'project' | 'reference';
export interface OriginalFileInput { name: string; base64: string }
export interface OriginalFileInfo { name: string; byteLength: number; sha256: string; importedVersion: number }
export interface MaterialInput {
  goalId: string;
  materialId: string | null;
  expectedVersion: number;
  kind: MaterialKind;
  title: string;
  content: string;
  source: string;
  originalFile?: OriginalFileInput;
}
export interface Material {
  id: string;
  goalId: string;
  version: number;
  kind: MaterialKind;
  title: string;
  content: string;
  source: string;
  createdAt: string;
  originalFile?: OriginalFileInfo;
}
